import View from './View';
import {
	getState,
	saveDownloadState,
	getDownloadState,
	clearDownloadState,
	getPreferredDownloadFormat,
	savePreferredDownloadFormat,
	getPreferredPdfQuality,
	savePreferredPdfQuality,
	getPreferredPdfPageSize,
	savePreferredPdfPageSize,
	DEFAULT_PDF_PAGE_SIZE,
} from '../model';
import { sanitizeFileName, getOverlayTitleForDownloadFormat } from '../helpers';

const getCurrentTabId = () => getState('currentTabId');

class DownloadView extends View {
	constructor(selector) {
		super(selector);
		const doc = typeof document !== 'undefined' ? document : null;
		this._appShell = doc ? doc.querySelector('#app_shell') : null;
		this._fileName = doc ? doc.querySelector('#fileName') : null;
		this._clearFileNameBtn = doc ? doc.querySelector('#clearFileNameBtn') : null;
		this._fileExtBadge = doc ? doc.querySelector('#fileExtBadge') : null;
		this._downloadBtnLabel = doc ? doc.querySelector('#downloadBtnLabel') : null;
		this._formatGroup = doc ? doc.querySelector('#formatRadioGroup') : null;
		this._pdfOptionsGroup = doc ? doc.querySelector('#pdf_options_group') : null;
		this._pdfQualityGroup = doc ? doc.querySelector('#pdfQualityGroup') : null;
		this._pdfPageSizeBtn = doc ? doc.querySelector('#pdfPageSizeBtn') : null;
		this._printPdfBtn = doc ? doc.querySelector('#printPdfBtn') : null;
		this._archiveHint = doc ? doc.querySelector('#archive_hint') : null;

		this._overlay = doc ? doc.querySelector('#downloading_overlay') : null;
		this._overlayTitle = doc ? doc.querySelector('#download_overlay_title') : null;
		this._progressBar = doc ? doc.querySelector('#download_progress_bar') : null;
		this._progressPct = doc ? doc.querySelector('#download_progress_pct') : null;
		this._progressStage = doc ? doc.querySelector('#download_progress_stage') : null;
		this._progressText = doc ? doc.querySelector('#download_progress_text') : null;
		this._errorMessage = doc ? doc.querySelector('#download_error_message') : null;
		this._overlayClose = doc ? doc.querySelector('#download_overlay_close') : null;

		this._isDownloading = false;
		this._progressListener = null;
		this._closeTimeout = null;
		this._safetyTimeout = null;
		this._downloadComplete = false;
		this._restorePromise = null;
		this._activeDownloadFormat = null;
		this._pdfPageSize = DEFAULT_PDF_PAGE_SIZE;
		this._selectedCount = 0;
		this._downloadHandler = null;

		if (this._overlayClose) {
			this._overlayClose.addEventListener('click', () => this._onOverlayCloseClick());
		}

		if (typeof browser !== 'undefined' && browser.runtime?.onMessage) {
			this._setupProgressListener();
		}

		if (this._formatGroup) {
			this._formatGroup.addEventListener('change', (e) => {
				if (e.target && e.target.name === 'downloadFormat') {
					const format = this._getDownloadFormat();
					savePreferredDownloadFormat(format).catch(() => {});
					this._applyFormatUi();
				}
			});
			setTimeout(() => this._applyFormatUi(), 0);
		}

		if (this._pdfQualityGroup) {
			this._pdfQualityGroup.addEventListener('change', (e) => {
				if (e.target && e.target.name === 'pdfQuality') {
					savePreferredPdfQuality(this._getPdfQuality()).catch(() => {});
				}
			});
		}

		if (this._pdfPageSizeBtn) {
			this._pdfPageSizeBtn.addEventListener('click', () => {
				if (this._isDownloading) return;
				this._pdfPageSize = this._pdfPageSize === 'fit' ? 'a4' : 'fit';
				this._updatePageSizeButton();
				savePreferredPdfPageSize(this._pdfPageSize).catch(() => {});
			});
			this._updatePageSizeButton();
		}

		if (this._clearFileNameBtn && this._fileName) {
			this._clearFileNameBtn.addEventListener('click', () => {
				this._fileName.value = '';
				this._fileName.focus();
			});
		}

		if (typeof window !== 'undefined') {
			window.addEventListener('beforeunload', () => {
				if (this._isDownloading && !this._downloadComplete) {
					const tabId = getCurrentTabId();
					if (tabId != null) {
						saveDownloadState(tabId, {
							isDownloading: true,
							progress: this._progressBar ? Number(this._progressBar.value) || 0 : 0,
							progressText: this._progressText ? this._progressText.textContent || '' : '',
							downloadComplete: false,
							downloadFormat: this._activeDownloadFormat || 'cbz',
						}).catch((err) => console.error('Error saving state on close:', err));
					}
				}
			});
		}
	}

	get isDownloading() {
		return this._isDownloading;
	}

	_setControlsDisabled(disabled) {
		if (this._formatGroup) {
			this._formatGroup.querySelectorAll('input[type="radio"]').forEach((el) => {
				el.disabled = disabled;
			});
		}
		if (this._pdfQualityGroup) {
			this._pdfQualityGroup.querySelectorAll('input[type="radio"]').forEach((el) => {
				el.disabled = disabled;
			});
		}
		if (this._pdfPageSizeBtn) this._pdfPageSizeBtn.disabled = disabled;
		if (this._printPdfBtn) this._printPdfBtn.disabled = disabled || this._selectedCount === 0;
		if (this._fileName) this._fileName.disabled = disabled;
		if (this._clearFileNameBtn) this._clearFileNameBtn.disabled = disabled;
	}

	_setAppShellInert(isInert) {
		if (!this._appShell && typeof document !== 'undefined') {
			this._appShell = document.querySelector('#app_shell');
		}
		if (this._appShell) {
			this._appShell.inert = !!isInert;
		}
	}

	_setDownloadFormat(format) {
		if (!this._formatGroup) return;
		const radio = this._formatGroup.querySelector(`input[name="downloadFormat"][value="${format}"]`);
		if (radio) radio.checked = true;
	}

	_getDownloadFormat() {
		if (!this._formatGroup) return 'cbz';
		const checked = this._formatGroup.querySelector('input[name="downloadFormat"]:checked');
		return checked && checked.value ? checked.value : 'cbz';
	}

	_setPdfQuality(quality) {
		if (!this._pdfQualityGroup) return;
		const radio = this._pdfQualityGroup.querySelector(`input[name="pdfQuality"][value="${quality}"]`);
		if (radio) radio.checked = true;
	}

	_getPdfQuality() {
		if (!this._pdfQualityGroup) return 'compact';
		const checked = this._pdfQualityGroup.querySelector('input[name="pdfQuality"]:checked');
		return checked && checked.value ? checked.value : 'compact';
	}

	_getPdfPageSize() {
		return this._pdfPageSize === 'a4' ? 'a4' : 'fit';
	}

	_updatePageSizeButton() {
		if (!this._pdfPageSizeBtn) return;
		const isFit = this._pdfPageSize !== 'a4';
		this._pdfPageSizeBtn.textContent = isFit ? 'Fit' : 'A4';
		this._pdfPageSizeBtn.title = isFit
			? 'PDF page layout: Fit to image (no white borders). Click to switch to A4.'
			: 'PDF page layout: A4 portrait (for printing). Click to switch to Fit to image.';
		this._pdfPageSizeBtn.setAttribute('aria-pressed', isFit ? 'true' : 'false');
	}

	_updateDownloadButtonLabel() {
		const format = this._getDownloadFormat().toUpperCase();
		const labelText = this._isDownloading
			? 'Downloading...'
			: this._selectedCount > 0
				? `Download ${format} (${this._selectedCount})`
				: `Download ${format}`;

		if (this._downloadBtnLabel) {
			this._downloadBtnLabel.textContent = labelText;
		} else if (this._parent) {
			this._parent.textContent = labelText;
		}
		if (this._parent) {
			this._parent.title = this._selectedCount > 0
				? `Download ${this._selectedCount} selected image(s) as ${format} (Ctrl+Enter)`
				: 'Select at least one image to download';
		}
	}

	async restorePreferredFormat() {
		if (this._isDownloading) return;
		const [format, quality, pageSize] = await Promise.all([
			getPreferredDownloadFormat(),
			getPreferredPdfQuality(),
			getPreferredPdfPageSize(),
		]);
		this._setDownloadFormat(format);
		this._setPdfQuality(quality);
		this._pdfPageSize = pageSize || DEFAULT_PDF_PAGE_SIZE;
		this._updatePageSizeButton();
		this._applyFormatUi();
	}

	_showOverlayCloseButton(label = 'Close') {
		if (this._overlayClose) this._overlayClose.textContent = label;
		if (this._overlay) this._overlay.classList.add('show-close');
	}

	_hideOverlayCloseButton() {
		if (this._overlay) this._overlay.classList.remove('show-close');
	}

	_applyFormatUi() {
		const format = this._getDownloadFormat();
		const isPdf = format === 'pdf';
		if (this._pdfOptionsGroup) {
			this._pdfOptionsGroup.classList.toggle('hidden', !isPdf);
		}
		if (this._archiveHint) {
			this._archiveHint.classList.toggle('hidden', isPdf);
		}
		if (this._fileExtBadge) {
			this._fileExtBadge.textContent = `.${format}`;
		}
		this._updateDownloadButtonLabel();
	}

	_onOverlayCloseClick() {
		const wasComplete = this._downloadComplete;
		this.hideDownloadingOverlay();
		if (wasComplete && typeof window !== 'undefined') {
			window.close();
		}
	}

	async _restoreDownloadState(tabId) {
		try {
			if (tabId == null) return false;
			const savedState = await getDownloadState(tabId);

			if (savedState && savedState.isDownloading) {
				if (savedState.downloadComplete && (savedState.progress ?? 0) < 100) {
					await clearDownloadState(tabId);
					return false;
				}

				if (!this._overlay || !this._progressBar || !this._progressText || !this._parent) {
					this._overlay = document.querySelector('#downloading_overlay');
					this._progressBar = document.querySelector('#download_progress_bar');
					this._progressPct = document.querySelector('#download_progress_pct');
					this._progressStage = document.querySelector('#download_progress_stage');
					this._progressText = document.querySelector('#download_progress_text');
					this._errorMessage = document.querySelector('#download_error_message');
					this._parent = document.querySelector('#download');
					this._overlayTitle = document.querySelector('#download_overlay_title');
				}

				if (!this._overlay || !this._progressBar || !this._progressText || !this._parent) {
					return false;
				}

				const savedFormat =
					savedState.downloadFormat && ['pdf', 'cbz', 'zip'].includes(savedState.downloadFormat)
						? savedState.downloadFormat
						: 'cbz';
				this._activeDownloadFormat = savedFormat;
				if (this._overlayTitle) {
					this._overlayTitle.textContent = getOverlayTitleForDownloadFormat(savedFormat);
				}
				this._setDownloadFormat(savedFormat);
				this._applyFormatUi();

				this._isDownloading = true;
				this._downloadComplete = savedState.downloadComplete || false;
				this._parent.disabled = true;
				this._setControlsDisabled(true);
				this._updateDownloadButtonLabel();

				this._overlay.classList.add('show');
				this._overlay.style.display = '';
				this._setAppShellInert(true);
				if (this._errorMessage) {
					this._errorMessage.classList.remove('show');
					this._errorMessage.textContent = '';
				}

				const progress = savedState.progress || 0;
				const isCompleted = progress >= 100;
				const progressText = isCompleted
					? savedState.progressText || 'Download complete!'
					: savedState.progressText || 'Download in progress...';
				this._updateProgress(progress, progressText);

				this._setupProgressListener();

				if (isCompleted) {
					this._downloadComplete = true;
					this._showOverlayCloseButton('Done');
					this._closeTimeout = setTimeout(() => {
						if (this._downloadComplete) {
							clearDownloadState(tabId);
							window.close();
						}
					}, 1200);
				}
				return true;
			}
			return false;
		} catch (error) {
			console.error('Error restoring download state:', error);
			return false;
		}
	}

	_setupProgressListener() {
		if (typeof browser === 'undefined' || !browser.runtime?.onMessage) return;

		if (this._progressListener) {
			browser.runtime.onMessage.removeListener(this._progressListener);
		}

		this._progressListener = (message, sender) => {
			if (!message || message.type !== 'downloadProgress') return undefined;
			const senderTabId = sender?.tab?.id ?? null;
			if (senderTabId == null) return undefined;

			if (message.progress >= 100 || message.error) {
				clearDownloadState(senderTabId);
			}

			const currentTabId = getCurrentTabId();
			if (senderTabId !== currentTabId) return undefined;

			if (!this._isDownloading) {
				if (this._overlay && this._parent) {
					this._isDownloading = true;
					this._downloadComplete = false;
					this._parent.disabled = true;
					this._setControlsDisabled(true);
					if (message.downloadFormat && this._overlayTitle) {
						this._activeDownloadFormat = message.downloadFormat;
						this._overlayTitle.textContent = getOverlayTitleForDownloadFormat(message.downloadFormat);
					}
					this._updateDownloadButtonLabel();
					this._overlay.classList.add('show');
					this._overlay.style.display = '';
					this._setAppShellInert(true);
					if (this._errorMessage) {
						this._errorMessage.classList.remove('show');
						this._errorMessage.textContent = '';
					}
				}
			}

			if (message.error) {
				this.showError(message.error);
				return undefined;
			}

			this.updateProgress(message.progress, message.text);

			if (message.progress >= 100) {
				this._downloadComplete = true;
				if (this._overlayTitle) {
					this._overlayTitle.textContent = 'Download complete!';
				}
				if (this._progressStage) {
					this._progressStage.textContent = 'Finished';
				}
				this._showOverlayCloseButton('Done');
				if (this._safetyTimeout) {
					clearTimeout(this._safetyTimeout);
					this._safetyTimeout = null;
				}
				// If no pages were skipped, auto-close cleanly after letting user see the saved file size
				if (!message.failedCount) {
					this._closeTimeout = setTimeout(() => {
						if (this._downloadComplete) {
							window.close();
						}
					}, 2600);
				}
			}

			return undefined;
		};

		browser.runtime.onMessage.addListener(this._progressListener);
	}

	_setFileNameFromTitle() {
		if (!this._fileName) return;

		const title = getState('title');
		if (title && title.trim()) {
			const sanitized = sanitizeFileName(title.trim());
			if (!this._fileName.value || this._fileName.value.trim() === '') {
				this._fileName.value = sanitized;
			}
		} else if (!this._fileName.value || this._fileName.value.trim() === '') {
			this._fileName.value = '';
		}
	}

	_buildMarkUp() {
		if (!this._parent) return null;
		const data = Array.isArray(this._data) ? this._data : [];
		this._selectedCount = data.filter((img) => img.checked === true).length;

		if (!this._isDownloading) {
			const hasSelected = this._selectedCount > 0;
			this._parent.disabled = !hasSelected;
			if (this._printPdfBtn) this._printPdfBtn.disabled = !hasSelected;
			this._updateDownloadButtonLabel();
		}

		this._setFileNameFromTitle();
		return null;
	}

	render(data) {
		this._data = data;
		this._buildMarkUp();
	}

	async restoreDownloadState(tabId) {
		const targetTabId = tabId ?? getCurrentTabId();
		if (targetTabId == null) return false;
		if (this._restorePromise) {
			return this._restorePromise;
		}
		this._restorePromise = this._restoreDownloadState(targetTabId);
		const result = await this._restorePromise;
		this._restorePromise = null;
		return result;
	}

	async checkAndRestoreState() {
		const tabId = getCurrentTabId();
		if (tabId == null) return;
		const savedState = await getDownloadState(tabId);
		if (savedState && savedState.isDownloading && !this._isDownloading) {
			await this._restoreDownloadState(tabId);
		}
	}

	showDownloadingOverlay(formatOverride = null) {
		this._isDownloading = true;
		this._downloadComplete = false;
		if (this._parent) {
			this._parent.disabled = true;
		}
		this._setControlsDisabled(true);
		this._updateDownloadButtonLabel();

		if (this._overlay) {
			this._overlay.classList.add('show');
			this._overlay.style.display = '';
			this._setAppShellInert(true);
		}
		this._hideOverlayCloseButton();
		if (this._errorMessage) {
			this._errorMessage.classList.remove('show');
			this._errorMessage.textContent = '';
		}
		const format = formatOverride || this._getDownloadFormat();
		this._activeDownloadFormat = format;
		if (this._overlayTitle) {
			this._overlayTitle.textContent = getOverlayTitleForDownloadFormat(format);
		}
		this._updateProgress(0, 'Preparing download...');
		const tabId = getCurrentTabId();
		if (tabId != null) {
			saveDownloadState(tabId, {
				isDownloading: true,
				progress: 0,
				progressText: 'Preparing download...',
				downloadComplete: false,
				downloadFormat: format,
			});
		}

		if (this._closeTimeout) {
			clearTimeout(this._closeTimeout);
			this._closeTimeout = null;
		}

		this._setupProgressListener();

		if (this._safetyTimeout) {
			clearTimeout(this._safetyTimeout);
		}
		this._safetyTimeout = setTimeout(() => {
			if (!this._downloadComplete && this._isDownloading) {
				console.warn('Download timeout - no completion message received');
				this._showOverlayCloseButton('Close');
				if (this._progressText) {
					this._progressText.textContent = 'Taking longer than expected. You can wait or close.';
				}
			}
		}, 300000);
	}

	hideDownloadingOverlay() {
		this._isDownloading = false;
		this._downloadComplete = false;
		this._activeDownloadFormat = null;
		if (this._parent) {
			this._parent.disabled = this._selectedCount === 0;
		}
		this._setControlsDisabled(false);
		this._updateDownloadButtonLabel();

		if (this._overlay) {
			this._overlay.classList.remove('show');
			this._overlay.style.display = '';
			this._setAppShellInert(false);
		}
		this._hideOverlayCloseButton();
		this._updateProgress(0, '');
		const tabId = getCurrentTabId();
		if (tabId != null) clearDownloadState(tabId);

		if (this._closeTimeout) {
			clearTimeout(this._closeTimeout);
			this._closeTimeout = null;
		}
		if (this._safetyTimeout) {
			clearTimeout(this._safetyTimeout);
			this._safetyTimeout = null;
		}
		if (this._progressListener && typeof browser !== 'undefined' && browser.runtime?.onMessage) {
			browser.runtime.onMessage.removeListener(this._progressListener);
			this._progressListener = null;
		}
	}

	showError(message) {
		if (this._errorMessage) {
			this._errorMessage.textContent = message || 'Download failed, please try again.';
			this._errorMessage.classList.add('show');
		}
		if (this._progressStage) {
			this._progressStage.textContent = 'Error';
		}
		if (this._progressText) {
			this._progressText.textContent = 'Download failed';
		}
		this._downloadComplete = false;
		this._showOverlayCloseButton('Close');
		const tabId = getCurrentTabId();
		if (tabId != null) clearDownloadState(tabId);

		if (this._closeTimeout) {
			clearTimeout(this._closeTimeout);
			this._closeTimeout = null;
		}
		if (this._safetyTimeout) {
			clearTimeout(this._safetyTimeout);
			this._safetyTimeout = null;
		}

		setTimeout(() => {
			this._isDownloading = false;
			this._activeDownloadFormat = null;
			if (this._parent) {
				this._parent.disabled = this._selectedCount === 0;
			}
			this._setControlsDisabled(false);
			this._updateDownloadButtonLabel();
		}, 1200);
	}

	_updateProgress(percentage, text) {
		const clamped = Math.max(0, Math.min(100, Math.round(Number(percentage) || 0)));
		if (this._progressBar) {
			this._progressBar.value = clamped;
		}
		if (this._progressPct) {
			this._progressPct.textContent = `${clamped}%`;
		}
		if (this._progressStage) {
			if (clamped >= 100) this._progressStage.textContent = 'Finished';
			else if (clamped >= 70) this._progressStage.textContent = 'Building file';
			else if (clamped > 0) this._progressStage.textContent = 'Downloading';
			else this._progressStage.textContent = 'Starting';
		}
		if (text && this._progressText) {
			this._progressText.textContent = text;
		}
	}

	updateProgress(percentage, text) {
		this._updateProgress(percentage, text);
		if (percentage >= 100) return;
		const tabId = getCurrentTabId();
		if (tabId == null) return;
		const formatToSave = this._activeDownloadFormat || 'cbz';
		if (this._isDownloading || percentage > 0) {
			saveDownloadState(tabId, {
				isDownloading: true,
				progress: percentage,
				progressText: text || '',
				downloadComplete: false,
				downloadFormat: formatToSave,
			}).catch((err) => console.error('DownloadView: Error saving progress state:', err));
		}
	}

	async _triggerDownload(downloadTypeOverride = null) {
		if (this._isDownloading || !this._downloadHandler) return;
		if (this._selectedCount === 0) return;

		let rawName = this._fileName && this._fileName.value ? this._fileName.value.trim() : '';
		if (!rawName) {
			rawName = sanitizeFileName(getState('title') || '') || 'download';
		}
		let baseName = sanitizeFileName(rawName);
		baseName = baseName.replace(/\.(pdf|cbz|zip)$/i, '') || 'download';
		if (this._fileName && this._fileName.value.trim() !== baseName) {
			this._fileName.value = baseName;
		}

		const format = downloadTypeOverride === 'browser' ? 'pdf' : this._getDownloadFormat();
		const downloadType = downloadTypeOverride || 'jspdf';
		const pdfQuality = this._getPdfQuality();
		const pdfPageSize = this._getPdfPageSize();

		this.showDownloadingOverlay(format);

		try {
			await this._downloadHandler(
				baseName,
				downloadType,
				format,
				(progress, text) => {
					if (progress !== undefined) {
						this.updateProgress(progress, text);
					}
				},
				pdfQuality,
				pdfPageSize,
			);

			if (downloadType !== 'jspdf') {
				const tabId = getCurrentTabId();
				if (tabId != null) clearDownloadState(tabId);
				setTimeout(() => {
					window.close();
				}, 800);
			}
		} catch (error) {
			console.error('Download error:', error);
			if (this._closeTimeout) {
				clearTimeout(this._closeTimeout);
				this._closeTimeout = null;
			}
			if (this._safetyTimeout) {
				clearTimeout(this._safetyTimeout);
				this._safetyTimeout = null;
			}
			if (this._progressListener && typeof browser !== 'undefined' && browser.runtime?.onMessage) {
				browser.runtime.onMessage.removeListener(this._progressListener);
				this._progressListener = null;
			}
			this.showError(error?.message || 'Download failed, please try again.');
		}
	}

	addHandlerDownloader(handler) {
		this._downloadHandler = handler;
		if (this._parent) {
			this._parent.addEventListener('click', () => {
				this._triggerDownload('jspdf');
			});
		}
		if (this._printPdfBtn) {
			this._printPdfBtn.addEventListener('click', () => {
				this._triggerDownload('browser');
			});
		}
		// IME-safe Enter in filename input triggers immediate download
		if (this._fileName) {
			this._fileName.addEventListener('keydown', (e) => {
				if (e.key === 'Enter' && !e.isComposing) {
					e.preventDefault();
					this._triggerDownload('jspdf');
				}
			});
		}
		// Global Ctrl+Enter / Cmd+Enter shortcut for 1-keystroke downloads
		if (typeof document !== 'undefined') {
			document.addEventListener('keydown', (e) => {
				if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.isComposing) {
					e.preventDefault();
					this._triggerDownload('jspdf');
				}
			});
		}
	}
}

export default new DownloadView('#download');
