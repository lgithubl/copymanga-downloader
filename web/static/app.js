import {loadGalTransitionFrame,clearGalTransitionFrame} from './gal-transition-frame.js'
import{loadInteractionReturn}from'./gal-interaction-return.js'
import { GAL_PRESETS } from '/gal-import-presets.js'
import { createThumbLoader, thumbSettingsFromConfig } from '/thumb-loader.js'
import { createGalBrowser } from '/gal-browse.js'
import { loadReaderWithRecovery, readerRouteSectionId } from '/gal-resume.js'
import { createExprReview } from '/gal-expr.js'
import { createGalPlayer } from '/gal-player.js'
import { ratioOfStep } from '/gal-engine.js'
import { HOVER_DELAY_MS, HOVER_MAX_COVER_RATIO, fitPreview, placeExpanded, worthExpanding } from '/hover-preview.js'
import { libraryRouteHash, parseLibraryRoute } from '/library-route.js'
import { createScrollButtons } from '/scroll-buttons.js'
const els = {
  token: document.querySelector('#token'),
  app: document.querySelector('#app'),
  sidebarToggle: document.querySelector('#sidebar-toggle'),
  username: document.querySelector('#username'),
  password: document.querySelector('#password'),
  login: document.querySelector('#login'),
  keyword: document.querySelector('#keyword'),
  search: document.querySelector('#search'),
  searchToolbar: document.querySelector('#search-toolbar'),
  results: document.querySelector('#results'),
  discoverOrdering: document.querySelector('#discover-ordering'),
  discoverTheme: document.querySelector('#discover-theme'),
  discoverRegion: document.querySelector('#discover-region'),
  discoverStatus: document.querySelector('#discover-status'),
  discoverLimit: document.querySelector('#discover-limit'),
  discoverRefresh: document.querySelector('#discover-refresh'),
  discoverFirst: document.querySelector('#discover-first'),
  discoverPrev: document.querySelector('#discover-prev'),
  discoverNext: document.querySelector('#discover-next'),
  discoverPage: document.querySelector('#discover-page'),
  discoverPageTotal: document.querySelector('#discover-page-total'),
  discoverJump: document.querySelector('#discover-jump'),
  discoverMeta: document.querySelector('#discover-meta'),
  discoverResults: document.querySelector('#discover-results'),
  discoverChapters: document.querySelector('#discover-chapters'),
  discoverComicTitle: document.querySelector('#discover-comic-title'),
  discoverChapterRefresh: document.querySelector('#discover-chapter-refresh'),
  discoverDownload: document.querySelector('#discover-download'),
  discoverDownloadAll: document.querySelector('#discover-download-all'),
  // 只收真正切视图的 tab：顶栏里还有个 .tab.tab-back 是「返回」，
  // 它没有 data-view，混进来会让点击走到 showView(undefined) 把所有视图隐掉
  tabs: [...document.querySelectorAll('.tab[data-view]')],
  views: [...document.querySelectorAll('.view')],
  chapters: document.querySelector('#chapters'),
  comicTitle: document.querySelector('#comic-title'),
  chapterRefresh: document.querySelector('#chapter-refresh'),
  download: document.querySelector('#download'),
  downloadAll: document.querySelector('#download-all'),
  jobs: document.querySelector('#jobs'),
  retryFailed: document.querySelector('#retry-failed'),
  clearActive: document.querySelector('#clear-active'),
  favoriteOrdering: document.querySelector('#favorite-ordering'),
  favoriteRefresh: document.querySelector('#favorite-refresh'),
  favorites: document.querySelector('#favorites'),
  downloadedRefresh: document.querySelector('#downloaded-refresh'),
  downloadedUpdate: document.querySelector('#downloaded-update'),
  downloadedImageCheck: document.querySelector('#downloaded-image-check'),
  downloadedUpdateScope: document.querySelector('#downloaded-update-scope'),
  inventoryProgress: document.querySelector('#inventory-progress'),
  inventoryProgressText: document.querySelector('#inventory-progress .inventory-progress-text'),
  inventoryProgressBar: document.querySelector('#inventory-progress-bar'),
  downloaded: document.querySelector('#downloaded'),
  downloadedKeyword: document.querySelector('#downloaded-keyword'),
  downloadedFirst: document.querySelector('#downloaded-first'),
  downloadedPrev: document.querySelector('#downloaded-prev'),
  downloadedNext: document.querySelector('#downloaded-next'),
  downloadedPage: document.querySelector('#downloaded-page'),
  downloadedPageTotal: document.querySelector('#downloaded-page-total'),
  downloadedJump: document.querySelector('#downloaded-jump'),
  downloadedLimit: document.querySelector('#downloaded-limit'),
  downloadedReadFilter: document.querySelector('#downloaded-read-filter'),
  downloadedImageFilter: document.querySelector('#downloaded-image-filter'),
  downloadedComicTitle: document.querySelector('#downloaded-comic-title'),
  downloadedComicMeta: document.querySelector('#downloaded-comic-meta'),
  downloadedMarkAllRead: document.querySelector('#downloaded-mark-all-read'),
  downloadedComicRefresh: document.querySelector('#downloaded-comic-refresh'),
  downloadedChapters: document.querySelector('#downloaded-chapters'),
  viewerTitle: document.querySelector('#viewer-title'),
  viewerMeta: document.querySelector('#viewer-meta'),
  viewerBack: document.querySelector('#viewer-back'),
  globalBack: document.querySelector('#global-back'),
  viewerView: document.querySelector('#viewer-view'),
  viewerImmersive: document.querySelector('#viewer-immersive'),
  viewerWidthAdjust: document.querySelector('#viewer-width-adjust'),
  viewerPrev: document.querySelector('#viewer-prev'),
  viewerNext: document.querySelector('#viewer-next'),
  viewerRefresh: document.querySelector('#viewer-refresh'),
  viewerImages: document.querySelector('#viewer-images'),
  taskSearch: document.querySelector('#task-search'),
  taskStatusFilter: document.querySelector('#task-status-filter'),
  taskClearCompleted: document.querySelector('#task-clear-completed'),
  taskList: document.querySelector('#task-list'),
  libraryType: document.querySelector('#library-type'),
  libraryTagSearch: document.querySelector('#library-tag-search'),
  librarySeriesSubtitle: document.querySelector('#library-series-subtitle'),
  librarySourceProfile: document.querySelector('#library-source-profile'),
  mergeGroups: document.querySelector('#merge-groups'),
  mergeRefresh: document.querySelector('#merge-refresh'),
  mergeRunPage: document.querySelector('#merge-run-page'),
  mergePrev: document.querySelector('#merge-prev'),
  mergeNext: document.querySelector('#merge-next'),
  mergePage: document.querySelector('#merge-page'),
  mergePageTotal: document.querySelector('#merge-page-total'),
  mergeJump: document.querySelector('#merge-jump'),
  mergeLimit: document.querySelector('#merge-limit'),
  mergePageInfo: document.querySelector('#merge-page-info'),
  mergeKeyword: document.querySelector('#merge-keyword'),
  mergeSearch: document.querySelector('#merge-search'),
  mergeIndexHint: document.querySelector('#merge-index-hint'),
  mergeDumpRefresh: document.querySelector('#merge-dump-refresh'),
  mergeDumpStatus: document.querySelector('#merge-dump-status'),
  mergeVndbRefresh: document.querySelector('#merge-vndb-refresh'),
  mergeVndbStatus: document.querySelector('#merge-vndb-status'),
  seriesModal: document.querySelector('#series-modal'),
  seriesModalTitle: document.querySelector('#series-modal-title'),
  seriesModalList: document.querySelector('#series-modal-list'),
  seriesModalClose: document.querySelector('#series-modal-close'),
  libraryTagClear: document.querySelector('#library-tag-clear'),
  libraryFind: document.querySelector('#library-find'),
  libraryFindCount: document.querySelector('#library-find-count'),
  libraryFindPrev: document.querySelector('#library-find-prev'),
  libraryFindNext: document.querySelector('#library-find-next'),
  libraryCardWidth: document.querySelector('#library-card-width'),
  libraryPageWidth: document.querySelector('#library-page-width'),
  libraryHoverRatio: document.querySelector('#library-hover-ratio'),
  mediaMore: document.querySelector('#media-more'),
  mediaDetailToggle: document.querySelector('#media-detail-toggle'),
  libraryFirst: document.querySelector('#library-first'),
  libraryPrev: document.querySelector('#library-prev'),
  libraryPage: document.querySelector('#library-page'),
  libraryPageTotal: document.querySelector('#library-page-total'),
  libraryJump: document.querySelector('#library-jump'),
  libraryNext: document.querySelector('#library-next'),
  libraryLimit: document.querySelector('#library-limit'),
  librarySort: document.querySelector('#library-sort'),
  librarySample: document.querySelector('#library-sample'),
  librarySearchPresetSelect: document.querySelector('#library-search-preset-select'),
  librarySearchPresetName: document.querySelector('#library-search-preset-name'),
  librarySearchPresetLoad: document.querySelector('#library-search-preset-load'),
  librarySearchPresetSave: document.querySelector('#library-search-preset-save'),
  librarySearchPresetDelete: document.querySelector('#library-search-preset-delete'),
  librarySearch: document.querySelector('#library-search'),
  libraryRefresh: document.querySelector('#library-refresh'),
  libraryIndexRebuild: document.querySelector('#library-index-rebuild'),
  libraryIndexStatus: document.querySelector('#library-index-status'),
  libraryItems: document.querySelector('#library-items'),
  libraryItemTitle: document.querySelector('#library-item-title'),
  libraryItemMeta: document.querySelector('#library-item-meta'),
  libraryItemTags: document.querySelector('#library-item-tags'),
  librarySaveTags: document.querySelector('#library-save-tags'),
  librarySubtitles: document.querySelector('#library-subtitles'),
  libraryThumbnails: document.querySelector('#library-thumbnails'),
  libraryUnits: document.querySelector('#library-units'),
  libraryTagScripts: document.querySelector('#library-tag-scripts'),
  mergeTagScripts: document.querySelector('#merge-tag-scripts'),
  libraryRunTagScripts: document.querySelector('#library-run-tag-scripts'),
  libraryRunPageTagScripts: document.querySelector('#library-run-page-tag-scripts'),
  libraryRunAllTagScripts: document.querySelector('#library-run-all-tag-scripts'),
  libraryDetailPanel: document.querySelector('#library-detail-panel'),
  libraryDetailToggle: document.querySelector('#library-detail-toggle'),
  libraryRunSelectedUnits: document.querySelector('#library-run-selected-units'),
  tagScriptsReload: document.querySelector('#tag-scripts-reload'),
  tagScriptUploadFile: document.querySelector('#tag-script-upload-file'),
  tagScriptUpload: document.querySelector('#tag-script-upload'),
  tagManagerRefresh: document.querySelector('#tag-manager-refresh'),
  tagManagerKeyword: document.querySelector('#tag-manager-keyword'),
  tagManagerSearch: document.querySelector('#tag-manager-search'),
  tagManagerFirst: document.querySelector('#tag-manager-first'),
  tagManagerPrev: document.querySelector('#tag-manager-prev'),
  tagManagerNext: document.querySelector('#tag-manager-next'),
  tagManagerPageInfo: document.querySelector('#tag-manager-page-info'),
  tagScriptsFirst: document.querySelector('#tag-scripts-first'),
  tagScriptsPrev: document.querySelector('#tag-scripts-prev'),
  tagScriptsNext: document.querySelector('#tag-scripts-next'),
  tagScriptsPageInfo: document.querySelector('#tag-scripts-page-info'),
  tagJobsFirst: document.querySelector('#tag-jobs-first'),
  tagJobsPrev: document.querySelector('#tag-jobs-prev'),
  tagJobsNext: document.querySelector('#tag-jobs-next'),
  tagJobsPageInfo: document.querySelector('#tag-jobs-page-info'),
  tagDisplayPriority: document.querySelector('#tag-display-priority'),
  tagManagerTags: document.querySelector('#tag-manager-tags'),
  tagManagerScripts: document.querySelector('#tag-manager-scripts'),
  tagManagerJobs: document.querySelector('#tag-manager-jobs'),
  historyType: document.querySelector('#history-type'),
  historyKeyword: document.querySelector('#history-keyword'),
  historyRefresh: document.querySelector('#history-refresh'),
  historyClear: document.querySelector('#history-clear'),
  historyList: document.querySelector('#history-list'),
  mediaImportType: document.querySelector('#media-import-type'),
  mediaImportProfile: document.querySelector('#media-import-profile'),
  mediaImportRefresh: document.querySelector('#media-import-refresh'),
  mediaImportItem: document.querySelector('#media-import-item'),
  mediaImportTitle: document.querySelector('#media-import-title'),
  mediaImportSourcePath: document.querySelector('#media-import-source-path'),
  mediaImportFilesLabel: document.querySelector('#media-import-files-label'),
  mediaImportFiles: document.querySelector('#media-import-files'),
  mediaImportTagScripts: document.querySelector('#media-import-tag-scripts'),
  mediaImportProfileConfig: document.querySelector('#media-import-profile-config'),
  mediaImportProfileConfigSave: document.querySelector('#media-import-profile-config-save'),
  mediaImportProfileConfigReset: document.querySelector('#media-import-profile-config-reset'),
  galPresetRow: document.querySelector('#gal-preset-row'),
  galPreset: document.querySelector('#gal-preset'),
  galPresetRefresh: document.querySelector('#gal-preset-refresh'),
  mediaImportSubmit: document.querySelector('#media-import-submit'),
  archiveJobPanel: document.querySelector('#archive-job-panel'),
  archiveJobStatus: document.querySelector('#archive-job-status'),
  archiveJobCancel: document.querySelector('#archive-job-cancel'),
  configArchiveCacheDir: document.querySelector('#config-archive-cache-dir'),
  configVndbIndexUrl: document.querySelector('#config-vndb-index-url'),
  configVndbDumpUrl: document.querySelector('#config-vndb-dump-url'),
  configVndbDumpDir: document.querySelector('#config-vndb-dump-dir'),
  configAnidbDumpUrl: document.querySelector('#config-anidb-dump-url'),
  configAnidbDumpDir: document.querySelector('#config-anidb-dump-dir'),
  mediaImportMeta: document.querySelector('#media-import-meta'),
  mediaImportItems: document.querySelector('#media-import-items'),
  mediaReaderTitle: document.querySelector('#media-reader-title'),
  mediaReaderMeta: document.querySelector('#media-reader-meta'),
  mediaViewerView: document.querySelector('#media-viewer-view'),
  mediaReaderBack: document.querySelector('#media-reader-back'),
  mediaReaderPrev: document.querySelector('#media-reader-prev'),
  mediaSectionSelect: document.querySelector('#media-section-select'),
  mediaReaderTheme: document.querySelector('#media-reader-theme'),
  mediaImmersive: document.querySelector('#media-immersive'),
  mediaWidthAdjust: document.querySelector('#media-width-adjust'),
  mediaPagePrev: document.querySelector('#media-page-prev'),
  mediaPageNext: document.querySelector('#media-page-next'),
  mediaReaderNext: document.querySelector('#media-reader-next'),
  mediaReaderContent: document.querySelector('#media-reader-content'),
  configSave: document.querySelector('#config-save'),
  configDownloadDir: document.querySelector('#config-download-dir'),
  configMetadataDir: document.querySelector('#config-metadata-dir'),
  configDownloadFormat: document.querySelector('#config-download-format'),
  configEnablePickedSyncGuard: document.querySelector('#config-enable-picked-sync-guard'),
  configComicDirFmt: document.querySelector('#config-comic-dir-fmt'),
  configChapterDirFmt: document.querySelector('#config-chapter-dir-fmt'),
  configToken: document.querySelector('#config-token'),
  configApiDomainMode: document.querySelector('#config-api-domain-mode'),
  configCustomApiDomain: document.querySelector('#config-custom-api-domain'),
  configEnableFileLogger: document.querySelector('#config-enable-file-logger'),
  configChapterConcurrency: document.querySelector('#config-chapter-concurrency'),
  configChapterDownloadIntervalSec: document.querySelector('#config-chapter-download-interval-sec'),
  configJobPollIntervalMs: document.querySelector('#config-job-poll-interval-ms'),
  toggleJobPoll: document.querySelector('#toggle-job-poll'),
  configImgConcurrency: document.querySelector('#config-img-concurrency'),
  configImgDownloadIntervalSec: document.querySelector('#config-img-download-interval-sec'),
  configViewerImageBatchSize: document.querySelector('#config-viewer-image-batch-size'),
  configSiteTheme: document.querySelector('#config-site-theme'),
  configReadColor: document.querySelector('#config-read-color'),
  configUnreadColor: document.querySelector('#config-unread-color'),
  configUpdateDownloadedComicsIntervalSec: document.querySelector('#config-update-downloaded-comics-interval-sec'),
  configMediaStreamApiBase: document.querySelector('#config-media-stream-api-base'),
  configMediaManagedBasePath: document.querySelector('#config-media-managed-base-path'),
  configMediaStreamBasePath: document.querySelector('#config-media-stream-base-path'),
  configMediaImportSourceRoots: document.querySelector('#config-media-import-source-roots'),
  configTextSectionChars: document.querySelector('#config-text-section-chars'),
  configEpubTtsApiBase: document.querySelector('#config-epub-tts-api-base'),
  configEpubTtsSpeakerAudio: document.querySelector('#config-epub-tts-speaker-audio'),
  configEpubTtsPromptAudio: document.querySelector('#config-epub-tts-prompt-audio'),
  configEpubTtsPromptText: document.querySelector('#config-epub-tts-prompt-text'),
  configEpubTtsVoice: document.querySelector('#config-epub-tts-voice'),
  configEpubTtsVoiceLoad: document.querySelector('#config-epub-tts-voice-load'),
  configEpubTtsVoiceList: document.querySelector('#config-epub-tts-voice-list'),
  configEpubTtsVoiceResult: document.querySelector('#config-epub-tts-voice-result'),
  configEpubTtsGptModel: document.querySelector('#config-epub-tts-gpt-model'),
  configEpubTtsSovitsModel: document.querySelector('#config-epub-tts-sovits-model'),
  configEpubTtsTextLanguage: document.querySelector('#config-epub-tts-text-language'),
  configEpubTtsPromptLanguage: document.querySelector('#config-epub-tts-prompt-language'),
  configEpubTtsReplacements: document.querySelector('#config-epub-tts-replacements'),
  configEpubTtsRules: document.querySelector('#config-epub-tts-rules'),
  configEpubTtsFlagCheck: document.querySelector('#config-epub-tts-flag-check'),
  configEpubTtsFlagResult: document.querySelector('#config-epub-tts-flag-result'),
  configEpubTtsPreviewInput: document.querySelector('#config-epub-tts-preview-input'),
  configEpubTtsPreviewRun: document.querySelector('#config-epub-tts-preview-run'),
  configEpubTtsPreviewResult: document.querySelector('#config-epub-tts-preview-result'),
  configEpubTtsMaxConcurrency: document.querySelector('#config-epub-tts-max-concurrency'),
  configEpubTtsBatchMaxSentences: document.querySelector('#config-epub-tts-batch-max-sentences'),
  configEpubTtsBatchMaxChars: document.querySelector('#config-epub-tts-batch-max-chars'),
  configGalTtsEnabled: document.querySelector('#config-gal-tts-enabled'),
  configGalTtsRules: document.querySelector('#config-gal-tts-rules'),
  configGalTtsLookahead: document.querySelector('#config-gal-tts-lookahead'),
  configGalTranslateEnabled: document.querySelector('#config-gal-translate-enabled'),
  configGalTranslateApiBase: document.querySelector('#config-gal-translate-api-base'),
  configGalTranslateApiKey: document.querySelector('#config-gal-translate-api-key'),
  configGalTranslateModel: document.querySelector('#config-gal-translate-model'),
  configGalTranslateSource: document.querySelector('#config-gal-translate-source'),
  configGalTranslateTarget: document.querySelector('#config-gal-translate-target'),
  configGalTranslatePrompt: document.querySelector('#config-gal-translate-prompt'),
  configGalTranslateBatch: document.querySelector('#config-gal-translate-batch'),
  configGalTranslateColor: document.querySelector('#config-gal-translate-color'),
  configGalTranslateContext: document.querySelector('#config-gal-translate-context'),
  configGalTranslateConcurrency: document.querySelector('#config-gal-translate-concurrency'),
  configGalTranslateLookahead: document.querySelector('#config-gal-translate-lookahead'),
  configGalTranslateTimeout: document.querySelector('#config-gal-translate-timeout'),
  configGalTranslateRetry: document.querySelector('#config-gal-translate-retry'),
  configMediaSubtitleExtensions: document.querySelector('#config-media-subtitle-extensions'),
  configLibraryDirectOpenRules: document.querySelector('#config-library-direct-open-rules'),
  configMediaNewTabRules: document.querySelector('#config-media-new-tab-rules'),
  configMediaNewTabAdd: document.querySelector('#config-media-new-tab-add'),
  configTagSearchNewTabRules: document.querySelector('#config-tag-search-new-tab-rules'),
  configTagSearchNewTabAdd: document.querySelector('#config-tag-search-new-tab-add'),
  configMediaCloseNewTabOnBack: document.querySelector('#config-media-close-new-tab-on-back'),
  configLibraryThumbFirstBatch: document.querySelector('#config-library-thumb-first-batch'),
  configLibraryThumbBatch: document.querySelector('#config-library-thumb-batch'),
  configLibraryThumbConcurrency: document.querySelector('#config-library-thumb-concurrency'),
  configLibraryThumbConcurrencyHidden: document.querySelector('#config-library-thumb-concurrency-hidden'),
  configThreadPoolSize: document.querySelector('#config-thread-pool-size'),
  configExportDir: document.querySelector('#config-export-dir'),
  configExportDirFmt: document.querySelector('#config-export-dir-fmt'),
  configMergePdfFmt: document.querySelector('#config-merge-pdf-fmt'),
  configCreatePdfConcurrency: document.querySelector('#config-create-pdf-concurrency'),
  configEnableMergePdf: document.querySelector('#config-enable-merge-pdf'),
  configExportSkipMode: document.querySelector('#config-export-skip-mode'),
}

let currentComicPathWord = ''
let currentComicTarget = 'search'
let latestComicRequest = { search: '', discover: '' }
let selectedComicByTarget = {
  search: { pathWord: '', title: '' },
  discover: { pathWord: '', title: '' },
}
let jobs = []
let downloaded = []
let downloadedPage = 1
let downloadedTotalPages = 1
let currentDownloadedComicPathWord = ''
let discoverOffset = 0
let discoverTotal = 0
let inventoryUpdate = null
let inventoryPollTimer = null
let downloadedRefreshTimer = null
let currentDownloadedComic = null
let viewerState = null
let viewerBatchSize = 5
let viewerBatch = null
let galleryBatch = null
let viewerReturnView = 'search-view'
let readingProgress = {}
let libraryTypes = []
let libraryItems = []
let libraryPage = 1
let libraryTotalPages = 1
let libraryTotalItems = 0
let libraryIndexStatus = null
let libraryStateRestored = false
let libraryHistory = []
let libraryHistoryByKey = new Map()

const LIBRARY_STATE_KEY = 'copymanga.library.state'
const MEDIA_SUBTITLE_SETTINGS_KEY = 'copymanga.mediaSubtitleOverlay'
let tagScripts = []
let tagJobs = []
let tagCatalog = []
let tagManagerPage = 1
let tagManagerPageSize = 200
let tagManagerTotal = 0
let tagManagerTotalPages = 1
let tagScriptsPage = 1
let tagScriptsPageSize = 200
let tagScriptsTotal = 0
let tagScriptsTotalPages = 1
let tagJobsPage = 1
let tagJobsPageSize = 200
let tagJobsTotal = 0
let tagJobsTotalPages = 1
let mediaTagDisplayKeys = []
let currentLibraryItem = null
let currentLibraryUnits = []
let currentLibraryProgress = null
let currentMediaReader = null
let mediaReturnView = 'library-view'
let mediaPageIndex = 0
let mediaPageCount = 1
let mediaPageStep = 1
let mediaMaxScrollLeft = 0
// 换章/打开后要恢复到的阅读比例，等 layoutMediaPages 真正排出版面时才换算成页码；null = 没有待恢复的
let mediaPendingResumeRatio = null
let libraryProgressTimer = null
let currentStreamCleanup = null
let currentStreamImmersiveToggle = null
let currentStreamSeekBy = null
let galleryImmersiveJumpOnce = null

// —— 媒体浏览的 URL 深链 / 多标签页 ——
// 每个浏览器标签页是独立的 JS 环境，阅读器那二十多个模块级单例互不干扰，所以"多标签页"
// 不用改阅读器本身，只要让一个标签页能靠 URL 直接落到某个条目/章节上：
//   #/media/{type}/{itemId}                                  按历史记录续读（和点"继续"一样）
//   #/media/{type}/{itemId}/{unitId}[?section={sectionId}]   打开指定章节
// 用 hash 而不是路径：服务端不用加路由，静态文件原样返回。
// 这些放在文件靠前的位置：下面的 bootMediaRoute 在模块加载时就要用，放后面会踩 const 的 TDZ。
const MEDIA_ROUTE_PREFIX = '#/media/'
let currentMediaRoute = null   // 当前阅读器对应的路由，openMediaUnit 成功后写入
let backgroundSyncStarted = false

function parseMediaRoute(hash = location.hash) {
  if (!hash.startsWith(MEDIA_ROUTE_PREFIX)) return null
  try {
    const [pathPart, queryPart = ''] = hash.slice(MEDIA_ROUTE_PREFIX.length).split('?')
    const [type, itemId, unitId = ''] = pathPart.split('/').map((part) => decodeURIComponent(part))
    if (!type || !itemId) return null
    const query = new URLSearchParams(queryPart)
    return { type, itemId, unitId, sectionId: query.get('section') || '', newTab: query.get('tab') === 'new' }
  } catch {
    return null   // 手敲的 URL 里有非法的 % 转义
  }
}

// newTab：这个标签页是「从媒体库/历史用新标签页打开」的。标记只放在 URL 里（刷新后还在，不用 session）：
// 当前标签页的 URL 带着它，syncMediaHash 重写 URL 时也要原样带上（mediaTabIsNew）。
function mediaRouteHash({ type, itemId, unitId = '', sectionId = '', newTab = false }) {
  let hash = `${MEDIA_ROUTE_PREFIX}${encodeURIComponent(type)}/${encodeURIComponent(itemId)}`
  if (unitId) hash += `/${encodeURIComponent(unitId)}`
  const query = []
  if (unitId && sectionId) query.push(`section=${encodeURIComponent(sectionId)}`)
  if (newTab) query.push('tab=new')
  if (query.length) hash += `?${query.join('&')}`
  return hash
}

// URL 只在"媒体浏览是当前视图、并且有阅读器"时反映它，其余时候清掉：否则从阅读器切去
// 别的页再刷新，会被拽回阅读器。用 replaceState：既不往历史栈里塞记录，也不会触发
// hashchange（不然自己改 URL 会让自己再打开一遍）。
function syncMediaHash() {
  const route = currentMediaRoute
  const showing = Boolean(route && els.mediaViewerView?.classList.contains('active'))
  if (showing) {
    const want = mediaRouteHash({ ...route, newTab: mediaTabIsNew })
    if (location.hash !== want) history.replaceState(null, '', `${location.pathname}${location.search}${want}`)
  } else if (parseMediaRoute()) {
    history.replaceState(null, '', `${location.pathname}${location.search}`)
  }
}

// 这个标签页是不是被「新标签页打开」开出来的（URL 带 tab=new 启动）。决定「返回」是关标签页还是回媒体库页。
const mediaTabIsNew = Boolean(parseMediaRoute()?.newTab || parseLibraryRoute()?.newTab)

// 点标签搜索用新标签页的判断：和「打开媒体」那份配置分开（tagSearchOpenInNewTabRules）。
// kind / profile 取自标签所在容器的 data-kind / data-profile（卡片/章节行/详情/历史）；认不出（比如标签管理页）时只看 Ctrl/⌘。
function shouldOpenTagSearchInNewTab(event, kind = '', profile = '') {
  if (event?.ctrlKey || event?.metaKey) return true
  return newTabRulesMatch(appConfig?.tagSearchOpenInNewTabRules, kind, profile)
}

// 规则 = [{ profile?, kind? }]：命中任意一条就开新页；一条规则里写了的字段都要匹配（AND）。
//   { profile } 这个导入方案；{ kind } 这种类型；{ profile, kind } 这个方案里的这种类型
function newTabRulesMatch(rules, kind = '', profile = '') {
  return (Array.isArray(rules) ? rules : []).some((rule) => (rule?.profile || rule?.kind)
    && (!rule.profile || rule.profile === profile) && (!rule.kind || rule.kind === kind))
}

// 条目的导入方案（sourceProfile）。普通视频没有 sourceProfile（空），统一叫 normal-video，和导入页的方案名一致。
function libraryProfileOf(entry) {
  return entry?.sourceProfile || (entry?.type === 'media' ? 'normal-video' : '')
}

// 规则文本框（JSON 数组）⇄ 规则：一条规则一行；解析失败要明确报错，不能悄悄当成空（会把用户写的规则清掉）
function formatNewTabRules(rules) {
  const list = Array.isArray(rules) ? rules : []
  return list.length ? `[\n${list.map((rule) => `  ${JSON.stringify(rule)}`).join(',\n')}\n]` : '[]'
}
function parseNewTabRules(text, label) {
  const raw = String(text || '').trim()
  if (!raw) return []
  let parsed
  try { parsed = JSON.parse(raw) } catch (error) { throw new Error(`「${label}」的规则不是合法的 JSON：${error.message}`) }
  if (!Array.isArray(parsed)) throw new Error(`「${label}」的规则必须是 JSON 数组，例如 [{"profile":"gal-import"}]`)
  return parsed
}
// 「添加」：把下拉里选的方案/类型作为一条规则加到文本框的数组里（已有就不重复）
function addNewTabRule(textarea, profileSelect, kindSelect, label) {
  const rules = parseNewTabRules(textarea.value, label)
  const rule = {}
  if (profileSelect.value) rule.profile = profileSelect.value
  if (kindSelect.value) rule.kind = kindSelect.value
  if (!rule.profile && !rule.kind) { alert('请至少选一个导入方案或一个类型'); return }
  if (!rules.some((r) => r && r.profile === rule.profile && r.kind === rule.kind)) rules.push(rule)
  textarea.value = formatNewTabRules(rules)
}

function openLibraryRouteInNewTab(fields) {
  // 页内匹配框里的文字一并带过去（调用方没显式给 find 时取当前框里的值）
  const find = fields.find ?? els.libraryFind?.value ?? ''
  window.open(`${location.origin}${location.pathname}${location.search}${libraryRouteHash({ ...fields, find }, { page: 1, newTab: true })}`, '_blank', 'noopener')
}

function openMediaRouteInNewTab(route) {
  // 必须在点击处理器里同步调用（前面不能有 await），否则会被浏览器当成弹窗拦掉
  window.open(`${location.origin}${location.pathname}${location.search}${mediaRouteHash({ ...route, newTab: true })}`, '_blank', 'noopener')
}

// Ctrl/⌘ 点击永远开新标签页（和浏览器里点链接的习惯一致）；普通点击：命中配置里任意一条规则才开新页。
// kind 是要打开的媒体类型（epub / text / video / audio / image-gallery），按配置里勾选的类型决定；
// 认不出类型（旧历史记录没记过）时只看 Ctrl/⌘。
function shouldOpenMediaInNewTab(event, kind = '', profile = '') {
  if (event?.ctrlKey || event?.metaKey) return true
  return newTabRulesMatch(appConfig?.mediaOpenInNewTabRules, kind, profile)
}

// 条目级入口（卡片「继续/打开」、历史「继续」）拿不到具体章节，用历史里记的上次章节类型，
// 没有就用条目的主要类型（索引里的 primaryKind；旧 EPUB 库类型本身就是 epub）。
function libraryEntryKind(entry) {
  return entry?.lastUnitKind || entry?.primaryKind || (entry?.type === 'epub' ? 'epub' : '')
}

// 从 URL 启动的标签页：落在阅读器上，不是默认的搜索页。
const bootMediaRoute = parseMediaRoute()

const bootLibraryRoute = bootMediaRoute ? null : parseLibraryRoute()
// 由「点标签用新标签页」开出来的标签页：不读也不写 localStorage 里的搜索状态
const libraryTabIsNew = Boolean(bootLibraryRoute?.newTab)
const JOB_POLL_KEY = 'copymanga.jobPollEnabled'
let jobPollIntervalMs = 5000
let jobPollTimer = null
let appConfig = null
const mediaReaderThemeClasses = ['reader-theme-light', 'reader-theme-dark', 'reader-theme-warm', 'reader-theme-sepia']
let galPlayer = null
const mediaModeClasses = ['media-mode-empty', 'media-mode-html', 'media-mode-images', 'media-mode-gal', 'media-mode-audio', 'media-mode-video']
const siteThemeClasses = ['site-theme-light', 'site-theme-dark', 'site-theme-warm', 'site-theme-sepia']
const defaultMediaImportProfiles = {
  'rj-media': {
    maxDepth: 6,
    idPattern: '(?:RJ|VJ|BJ|EJ)\\d{6,8}',
    defaultMetadataActions: ['builtin-scan-media-units', 'builtin-subtitles', 'rj-dlsite-v1', 'rj-series-v1', 'media-info-v1', 'builtin-thumbnails'],
    fetchDlsiteCover: true,
    fetchDlsiteTitle: true,
    dlsiteRequestMinIntervalMs: 1500,
    dlsiteRequestJitterMs: 800,
  },
  // 文本媒体：workKeyFromTitle = 新建合集时按合集名称写作品键 title:<名称>（同名合集进合并页候选）。默认关
  'text-media': {
    workKeyFromTitle: false,
  },
  // 原先靠 scriptHints 模糊匹配勾上字幕扫描，去掉模糊匹配后在这里显式列出，
  // 行为与之前一致（但不再误勾 AI 字幕/翻译）
  'normal-video': {
    defaultMetadataActions: ['builtin-subtitles', 'media-info-v1'],
  },
  // 导入时已经建好章节、配好字幕，所以不需要 builtin-scan-media-units；
  // builtin-subtitles 留着是为了刷出「字幕v1: 有/无」tag，媒体库的字幕筛选靠它。
  // anidb-udp-v1 读的是 anidb-v1 写的「AniDB: <aid>」tag 和缓存的 anime XML，必须后跑。
  // 注意：执行顺序不由这个数组决定——提交的是 checkedTagScriptIds() 的 DOM 顺序，
  // 也就是服务端按 name localeCompare 排的顺序（「AniDB v1」< 「C AniDB日文名 v1」）。
  // 改脚本显示名时要保证这个先后关系还在。
  'monthly-ani': {
    defaultMetadataActions: ['builtin-subtitles', 'anidb-v1', 'anidb-udp-v1', 'media-info-v1', 'builtin-thumbnails'],
  },
  // 压缩包图集：封面 + 页数/文件名标签
  // 路径导入的参数（导入页「导入方案配置」JSON 里改；limit 0 = 不限；dryRun 只统计；zipFilenameEncoding 写进每个条目）
  'archive-gallery': {
    limit: 0,
    dryRun: false,
    zipFilenameEncoding: 'utf-8',
    defaultMetadataActions: ['archive-gallery-thumbnail-v1', 'archive-gallery-tags-v1'],
  },
  // Gal 导入：rootDir 下每个子目录一个作品，目录本身就是数据（不 mv、不拷贝），只建元数据
  // （和服务端 GAL_DEFAULT_OPTIONS 对齐：adapters = 脚本格式适配器；defaultMetadataActions = 导入时默认勾的元数据脚本；
  //  可选 config = 新条目的初始 config，比如 {"game":{"id":"monmusu"}}，见 web/library/gal/README.md）
  // 也可以写成对象数组：一次导入多个游戏，每个游戏一项，各用自己的 rootDir / adapters / config / defaultMetadataActions / dryRun
  'gal-import': {
    rootDir: '/data/gal',
    adapters: ['uviewer-csv'],
    defaultMetadataActions: ['gal-layout', 'vndb-v1'],
    dryRun: false,
  },
  // 迁移 LANraragi：dryRun 默认 true（只出报告），确认后改 false 才写；limit 限量；overwrite 用 LRR 内容覆盖已存在的
  'lrr-init': {
    dryRun: true,
    overwrite: false,
    limit: 0,
    concurrency: 16,
    zipFilenameEncoding: 'utf-8',
  },
}
const mediaImportTypeInfo = {
  archive: { label: '压缩包图集', unit: '个压缩包', accept: '.zip,application/zip', source: true },
  // deprecated：旧的 EPUB 库类型导入，只能上传、没有目录来源/导入方案。新导入请用「EPUB 媒体」方案（媒体类型）。
  // 类型本身继续注册，已经导入的合集照常能读。
  epub: { label: 'EPUB', unit: '个 EPUB', accept: '.epub,application/epub+zip', source: false, deprecated: true },
  media: { label: '媒体', unit: '个媒体项', accept: '.zip,.epub,application/epub+zip,.aac,.flac,.m4a,.mp3,.ogg,.opus,.wav,.webm,.m4v,.mkv,.mov,.mp4,.jpg,.jpeg,.png,.gif,.srt,.vtt,.crt,.ass,.ssa,.lrc,.sbv,.smi,.sami,.ttml,.dfxp,.xml,.sub,image/*,audio/*,video/*', source: true },
  // Gal：作品是整个目录，不上传、不填路径；根目录在「导入方案配置」JSON 的 rootDir 里（默认 <data>/gal）
  gal: { label: 'Gal', unit: '个剧情脚本', accept: '', source: false },
}
const LRR_INIT_PROFILE_KEY = 'lrr-init'
const mediaImportProfiles = {
  custom: { label: '自定义', type: 'media', sourcePlaceholder: '/input/album' },
  'rj-media': { label: 'RJ 媒体', type: 'media', sourcePlaceholder: '/input/rj', batch: true },
  'normal-video': { label: '普通视频', type: 'media', sourcePlaceholder: '/input/video' },
  // batch: true —— 一个来源目录会产出多个合集（每个视频一个），和 rj-media 同类
  'monthly-ani': { label: '月度 ANI', type: 'media', sourcePlaceholder: '/input/ani', batch: true },
  // 文本（EPUB / TXT）作为媒体类型导入：一次导入的多个文件放进同一个合集（和旧 EPUB 导入一致）。
  // 不带任何默认脚本——扫描和缩略图对文本都是空操作（缩略图只处理音视频，EPUB 封面导入时已经取好）。
  // 只有用这个方案导入的合集才会把 .txt 当文本章节识别（RJ 音声等合集里的 README.txt 不受影响）。
  'text-media': {
    label: '文本媒体',
    type: 'media',
    sourcePlaceholder: '/input/books',
    accept: '.epub,application/epub+zip,.txt,text/plain',
    filesLabel: '文本',
    noDefaultScripts: true,
    // 「导入方案配置」JSON：workKeyFromTitle（默认 false）= 新建合集时按合集名称写作品键，同名合集进合并页候选
    configJson: true,
  },
  // 压缩包图集：一个压缩包一个条目（现在只有 zip）。路径导入（目录里递归找 zip，mv 进受管目录）是后台任务；
  // 也可以直接上传。
  'archive-gallery': {
    label: '压缩包图集',
    type: 'archive',
    sourcePlaceholder: '/input/zips',
    accept: '.zip,application/zip',
    filesLabel: '压缩包',
    batch: true,
    archiveJob: true,
  },
  // Gal 导入：不上传、不填来源路径；扫根目录（导入方案 JSON 的 rootDir）里每个子目录建一个条目
  'gal-import': {
    label: 'Gal 导入',
    type: 'gal',
    batch: true,
    noSource: true,
    configJson: true,   // 默认勾哪些元数据脚本：脚本自己的 defaultEnabled + 方案 JSON 里的 defaultMetadataActions（和别的方案一样）
  },
  // 迁移 LANraragi：读临时 Redis + 只读挂载的内容目录，原地引用 zip；可反复运行。参数都在配置页。
  [LRR_INIT_PROFILE_KEY]: {
    label: '初始化压缩包图集（待废弃）',
    type: 'archive',
    batch: true,
    deprecated: true,
    noSource: true,
    noDefaultScripts: true,
    archiveJob: true,
    migration: true,
  },
  epub: { label: 'EPUB（已废弃）', type: 'epub', sourcePlaceholder: '', deprecated: true },
}
const DEPRECATED_EPUB_IMPORT_NOTICE = '「EPUB」导入已废弃，新导入请选「文本媒体」方案（支持 EPUB 和 TXT，已有的 EPUB 合集不受影响）。'
const mediaPlaybackRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]
const defaultMediaSubtitleExtensions = 'srt,vtt,crt,ass,ssa,lrc,sbv,smi,sami,ttml,dfxp,xml,sub'
const stageLabels = {
  created: '创建完成',
  fetching_comic: '获取漫画信息',
  comic_ready: '漫画信息完成',
  fetching_chapter: '获取章节信息',
  chapter_ready: '章节图片列表完成',
  preparing_chapter: '准备章节目录',
  downloading_images: '下载图片',
  images_ready: '所有图片完成',
  writing_metadata: '写入元数据',
  metadata_ready: '元数据完成',
  completed: '完成',
  failed: '失败',
  superseded: '已重试',
}

els.token.value = localStorage.getItem('copymanga.token') || ''
els.token.addEventListener('input', () => localStorage.setItem('copymanga.token', els.token.value.trim()))
const savedSidebarCollapsed = localStorage.getItem('copymanga.sidebarCollapsed')
els.app.classList.toggle('sidebar-collapsed', savedSidebarCollapsed === null ? true : savedSidebarCollapsed === '1')
els.sidebarToggle.textContent = els.app.classList.contains('sidebar-collapsed') ? '›' : '‹'
els.sidebarToggle.title = els.app.classList.contains('sidebar-collapsed') ? '展开任务栏' : '收缩任务栏'
els.mediaReaderTheme.value = localStorage.getItem('copymanga.mediaReaderTheme') || 'light'

async function api(path, options = {}) {
  const resp = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  const data = await resp.json()
  if (!resp.ok) throw Object.assign(new Error(data.error || `HTTP ${resp.status}`), { status: resp.status })
  return data
}

async function apiForm(path, formData) {
  const resp = await fetch(path, {
    method: 'POST',
    body: formData,
  })
  const data = await resp.json()
  if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`)
  return data
}

function setLoading(button, loading) {
  button.disabled = loading
  button.dataset.text ||= button.textContent
  button.textContent = loading ? '处理中...' : button.dataset.text
}

function pickComicTitle(item) {
  return item.name || item.title || item.comic?.name || item.path_word || '未知漫画'
}

function pickComicPathWord(item) {
  return item.path_word || item.pathWord || item.comic?.path_word || item.comic?.pathWord
}

function pickComicCover(item) {
  return item.cover || item.comic?.cover || ''
}

function readChapterSet(comicPathWord) {
  return new Set(Object.keys(readingProgress[comicPathWord]?.readChapters || {}))
}

function allChapterUuidsOf(item) {
  if (Array.isArray(item.allChapterUuids)) return item.allChapterUuids.filter(Boolean)
  const groupsChapters = item.groupsChapters || item.comic?.groupsChapters || item.comic?.groups || {}
  return Object.values(groupsChapters)
    .flatMap((chapters) => Array.isArray(chapters) ? chapters : [])
    .map(chapterId)
    .filter(Boolean)
}

function readingStats(item) {
  const pathWord = pickComicPathWord(item) || item.comicPathWord
  const read = readChapterSet(pathWord)
  const all = allChapterUuidsOf(item)
  const total = all.length || Number(item.remoteChapterTotal || 0) || 0
  const readCount = all.length
    ? all.filter((uuid) => read.has(uuid)).length
    : read.size
  return { pathWord, readCount, total, hasAnyRead: read.size > 0 }
}

function readingClassForItem(item) {
  const stats = readingStats(item)
  if (stats.total > 0 && stats.readCount >= stats.total) return ' read-all'
  if (stats.readCount > 0 || stats.hasAnyRead) return ' partial-read'
  return ' unread-all'
}

function inventoryReadMatches(item) {
  const filter = els.downloadedReadFilter?.value || 'all'
  if (filter === 'all') return true
  const stats = readingStats(item)
  if (filter === 'hasUnread') return stats.total > 0 && stats.readCount < stats.total
  if (filter === 'allRead') return stats.total > 0 && stats.readCount >= stats.total
  if (filter === 'unread') return stats.readCount === 0
  return true
}

function chapterId(chapter) {
  return chapter.uuid || chapter.chapter_uuid || chapter.chapterUuid
}

function chapterTitle(chapter) {
  return chapter.name || chapter.chapter_name || chapter.chapterTitle || chapter.chapter_title || chapterId(chapter)
}

function shortChapterTitle(chapter) {
  const title = chapterTitle(chapter)
  const order = chapter.ordered ?? chapter.index ?? chapter.order
  return order === undefined || String(title).includes(String(order)) ? title : `${order} ${title}`
}

function chapterPayloads(data) {
  return Object.values(data.groupsChapters || {})
    .flatMap((chapters) => Array.isArray(chapters) ? chapters : [])
    .map((chapter) => ({
      chapterUuid: chapterId(chapter),
      chapterTitle: shortChapterTitle(chapter),
    }))
    .filter((chapter) => chapter.chapterUuid)
}

function renderResults(data) {
  const list = data.list || data.comics || data.results?.list || []
  els.results.innerHTML = ''
  renderComicCards(els.results, list)
}

function renderComicCards(container, list, onPick = undefined) {
  const downloadedPathWords = new Set(downloaded.map((item) => item.comicPathWord))
  container.innerHTML = ''
  for (const item of list) {
    const comic = item.comic || item
    const pathWord = pickComicPathWord(comic)
    const isDownloaded = comic.isDownloaded || downloadedPathWords.has(pathWord)
    const progress = readingProgress[pathWord]
    const card = document.createElement('article')
    card.className = `card${isDownloaded ? ' downloaded-card' : ''}${readingClassForItem(comic)}`
    card.innerHTML = `
      ${renderCover(pickComicCover(comic), pickComicTitle(comic))}
      <div class="card-body">
        <div class="card-title">${escapeHtml(pickComicTitle(comic))}</div>
        <div class="muted">${escapeHtml(pathWord || '')}</div>
        ${isDownloaded ? '<div class="badge">已下载</div>' : ''}
        ${progress?.lastChapterUuid ? '<button class="card-read secondary" type="button">阅读</button>' : ''}
      </div>
    `
    card.querySelector('.card-read')?.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      openChapterViewer({
        comicPathWord: pathWord,
        chapterUuid: progress.lastChapterUuid,
        title: progress.lastChapterTitle,
        comicTitle: pickComicTitle(comic),
      })
    })
    card.addEventListener('click', () => {
      if (onPick) {
        onPick(pathWord, pickComicTitle(comic))
      } else {
        showView('search-view')
        loadComic(pathWord, 'search', pickComicTitle(comic))
      }
    })
    container.append(card)
  }
  if (list.length === 0) container.innerHTML = '<p class="muted">没有结果</p>'
}

function renderDiscover(data) {
  const list = data.list || []
  discoverTotal = Number(data.total || 0)
  const limit = Number(data.limit || els.discoverLimit.value || 10)
  discoverOffset = Number(data.offset || discoverOffset)
  const page = Math.floor(discoverOffset / limit) + 1
  const totalPages = Math.max(1, Math.ceil(discoverTotal / limit))
  els.discoverMeta.textContent = `共 ${discoverTotal} 部 · ${page}/${totalPages} 页`
  els.discoverPage.value = String(page)
  els.discoverPage.max = String(totalPages)
  els.discoverPageTotal.textContent = `/ ${totalPages} 页`
  els.discoverFirst.disabled = discoverOffset <= 0
  els.discoverPrev.disabled = discoverOffset <= 0
  els.discoverNext.disabled = discoverOffset + limit >= discoverTotal
  renderComicCards(els.discoverResults, list, (pathWord, title) => loadComic(pathWord, 'discover', title))
}

function renderDownloaded(payload) {
  const isPaged = payload && !Array.isArray(payload) && Array.isArray(payload.items)
  const list = isPaged ? payload.items : payload
  downloaded = list
  els.downloaded.innerHTML = ''
  const visibleList = isPaged ? list : list.filter(inventoryReadMatches)
  const limit = Math.max(1, Number(els.downloadedLimit.value || 10))
  const totalPages = isPaged ? Math.max(1, Number(payload.totalPages || 1)) : Math.max(1, Math.ceil(visibleList.length / limit))
  downloadedTotalPages = totalPages
  downloadedPage = isPaged ? Math.max(1, Number(payload.page || 1)) : Math.max(1, Math.min(totalPages, downloadedPage))
  const offset = isPaged ? 0 : (downloadedPage - 1) * limit
  if (document.activeElement !== els.downloadedPage) {
    els.downloadedPage.value = String(downloadedPage)
  }
  els.downloadedPage.max = String(totalPages)
  els.downloadedPageTotal.textContent = `/ ${totalPages} 页`
  els.downloadedFirst.disabled = downloadedPage <= 1
  els.downloadedPrev.disabled = downloadedPage <= 1
  els.downloadedNext.disabled = downloadedPage >= totalPages

  for (const item of visibleList.slice(offset, offset + limit)) {
    const remoteChapterTotal = Number.isFinite(Number(item.remoteChapterTotal)) ? Number(item.remoteChapterTotal) : null
    const chapterTotalText = remoteChapterTotal && remoteChapterTotal > 0 ? String(remoteChapterTotal) : '?'
    const progress = readingProgress[item.comicPathWord]
    const stats = readingStats(item)
    const imageCheck = imageCheckSummaryText(item.imageCheckSummary)
    const readTarget = progress?.lastChapterUuid || item.allChapterUuids?.[0] || item.chapterUuids?.[0] || ''
    const card = document.createElement('article')
    card.className = `card downloaded-card ${readingClassForItem(item)}`
    card.innerHTML = `
      ${renderCover(item.cover, item.title)}
      <div class="card-body">
        <div class="card-title">${escapeHtml(item.title)}</div>
        <div class="muted">${escapeHtml(item.comicPathWord)}</div>
        <div class="muted">本地 ${item.chapterCount}/${chapterTotalText} 章 · 已读 ${stats.readCount}/${stats.total || '?'} · ${item.imageCount} 张图 · ${escapeHtml(item.path)}</div>
        <div class="badge">已下载</div>
        ${imageCheck ? `<div class="badge ${escapeHtml(imageCheck.className)}">${escapeHtml(imageCheck.text)}</div>` : ''}
        ${readTarget ? `<button class="card-read secondary" type="button">${progress?.lastChapterUuid ? '阅读' : '开始'}</button>` : ''}
      </div>
    `
    card.querySelector('.card-read')?.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      openChapterViewer({
        comicPathWord: item.comicPathWord,
        chapterUuid: readTarget,
        title: progress?.lastChapterTitle || readTarget,
        comicTitle: item.title,
      })
    })
    if (item.comicPathWord) {
      card.addEventListener('click', () => {
        loadDownloadedComic(item.comicPathWord)
      })
    }
    els.downloaded.append(card)
  }
  if (visibleList.length === 0) els.downloaded.innerHTML = '<p class="muted">暂无符合条件的本地库存</p>'
}

function imageCheckSummaryText(summary = {}) {
  const failed = Number(summary.failed || 0)
  const checking = Number(summary.checking || 0)
  const pending = Number(summary.pending || 0)
  const unknown = Number(summary.unknown || 0)
  const total = Number(summary.total || 0)
  const passed = Number(summary.passed || 0)
  if (failed > 0) return { text: `异常 ${failed}`, className: 'image-check-failed' }
  if (checking > 0 || pending > 0) return { text: `检查中 ${checking + pending}`, className: 'image-check-checking' }
  if (unknown > 0) return { text: `未检查 ${unknown}`, className: 'image-check-unknown' }
  if (total > 0 && passed === total) return { text: '图片OK', className: 'image-check-passed' }
  return null
}

function imageCheckChapterText(chapter = {}) {
  const check = chapter.imageCheck || {}
  const status = check.status || 'unknown'
  if (status === 'passed') return { text: '图片OK', className: 'image-check-passed' }
  if (status === 'failed') return { text: `异常 ${check.failed || 0}`, className: 'image-check-failed' }
  if (status === 'checking' || status === 'pending') return { text: '检查中', className: 'image-check-checking' }
  return { text: '未检查', className: 'image-check-unknown' }
}

function jumpDownloadedPage() {
  downloadedPage = Math.max(1, Math.min(downloadedTotalPages, Math.floor(Number(els.downloadedPage.value || 1))))
  loadDownloaded()
}

function comicPanel(target) {
  const isDiscover = target === 'discover'
  return {
    title: isDiscover ? els.discoverComicTitle : els.comicTitle,
    chapters: isDiscover ? els.discoverChapters : els.chapters,
    refresh: isDiscover ? els.discoverChapterRefresh : els.chapterRefresh,
    download: isDiscover ? els.discoverDownload : els.download,
    downloadAll: isDiscover ? els.discoverDownloadAll : els.downloadAll,
  }
}

function renderChapterLoadError({ target, pathWord, title, message }) {
  const panel = comicPanel(target)
  panel.title.textContent = title || pathWord || '章节'
  panel.refresh.disabled = false
  panel.download.disabled = true
  panel.downloadAll.disabled = true
  panel.chapters.className = 'chapters empty-panel'
  panel.chapters.innerHTML = `
    <div class="chapter-error">
      <p>加载章节失败：${escapeHtml(message)}</p>
      <button class="secondary" type="button">刷新章节</button>
    </div>
  `
  panel.chapters.querySelector('button')?.addEventListener('click', () => loadComic(pathWord, target, title))
}

function showView(id) {
  // 离开沉浸所属的视图就收起沉浸态，否则顶栏会一直是 fixed+收起的，别的页没法用。
  // 切章也走 showView('viewer-view')，所以只在「换了视图」时才收。
  if (galleryImmersiveView && galleryImmersiveView !== id) exitGalleryImmersive()
  if (epubImmersive && id !== 'media-viewer-view') exitEpubImmersive()
  if (galImmersive && id !== 'media-viewer-view') exitGalImmersive()
  for (const view of els.views) view.classList.toggle('active', view.id === id)
  for (const tab of els.tabs) tab.classList.toggle('active', tab.dataset.view === id)
  els.searchToolbar.classList.toggle('hidden', id !== 'search-view')
  els.app.classList.toggle('media-viewer-focused', id === 'media-viewer-view')
  // 从 URL 直接落在阅读器上的标签页不建 EventSource、不轮询（阅读器用不上，见
  // startBackgroundSync）；一旦离开阅读器去别的页，那些页面要实时更新，这时才启动。
  // 普通标签页启动时已经启动过了，这里是空操作。
  // 点标签开出来的搜索页（tab=new）也是只读页：它的第一个视图（媒体库）不启动；去别的视图时才启动。
  if (id !== 'media-viewer-view' && !(libraryTabIsNew && id === 'library-view')) startBackgroundSync()
  syncMediaHash()
}

function renderComic(data, target = 'search') {
  const panel = comicPanel(target)
  const comicPathWord = data.comic?.path_word || data.comic?.pathWord || data.path_word || ''
  currentComicPathWord = comicPathWord
  currentComicTarget = target
  const title = data.comic?.name || data.name || '章节'
  selectedComicByTarget[target] = { pathWord: comicPathWord, title }
  panel.title.textContent = title
  panel.refresh.disabled = false
  panel.download.disabled = false
  panel.downloadAll.disabled = false
  renderChapterGroups(data, panel.chapters, comicPathWord)
}

function renderChapterGroups(data, chaptersEl, comicPathWord) {
  const read = readChapterSet(comicPathWord)
  const comicTitle = data.comic?.name || data.name || comicPathWord
  chaptersEl.classList.remove('empty-panel')
  chaptersEl.innerHTML = ''
  for (const [groupPathWord, chapters] of Object.entries(data.groupsChapters || {})) {
    const group = document.createElement('div')
    group.className = 'group'
    const title = data.groups?.[groupPathWord]?.name || data.groups?.[groupPathWord]?.title || groupPathWord
    group.innerHTML = `<h3>${escapeHtml(title)}</h3>`

    for (const chapter of chapters) {
      const id = chapterId(chapter)
      const isDownloaded = chapter.isDownloaded === true
      const isRead = read.has(id)
      const title = shortChapterTitle(chapter)
      const fullTitle = `${chapterTitle(chapter)} · ${id}`
      const imageCheck = imageCheckChapterText(chapter)
      const row = document.createElement('label')
      row.className = `chapter${isDownloaded ? ' downloaded-chapter' : ''}${isRead ? ' read-chapter' : ' unread-chapter'}`
      row.title = fullTitle
      row.innerHTML = `
        <input type="checkbox" value="${escapeHtml(id)}" ${isDownloaded ? 'disabled' : ''} />
        <span class="chapter-copy">
          <span class="chapter-title">${escapeHtml(title)}</span>
          <span class="muted">${isDownloaded ? '已下载' : ''}</span>
        </span>
        ${isDownloaded ? `<span class="badge ${escapeHtml(imageCheck.className)}">${escapeHtml(imageCheck.text)}</span>` : ''}
        <button class="chapter-view secondary" type="button">${isDownloaded ? '浏览' : '预览'}</button>
        ${isDownloaded ? '<button class="chapter-image-check secondary" type="button" title="检查本章图片">检查</button>' : ''}
        <button class="chapter-redownload danger" type="button">重下</button>
      `
      row.addEventListener('click', (event) => {
        if (event.target.closest('button') || event.target.closest('input')) return
        event.preventDefault()
        openChapterViewer({
          comicPathWord,
          chapterUuid: id,
          title,
          comicTitle,
        })
      })
      row.querySelector('.chapter-view').addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        openChapterViewer({
          comicPathWord,
          chapterUuid: id,
          title,
          comicTitle,
        })
      })
      row.querySelector('.chapter-image-check')?.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        requestChapterImageCheck({
          comicPathWord,
          chapterUuid: id,
          chapterTitle: chapterTitle(chapter),
          button: event.currentTarget,
        })
      })
      row.querySelector('.chapter-redownload').addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        createDownload([id], [event.currentTarget], { comicPathWord, force: true })
      })
      group.append(row)
    }
    chaptersEl.append(group)
  }
  if (!Object.keys(data.groupsChapters || {}).length) {
    chaptersEl.classList.add('empty-panel')
    chaptersEl.textContent = '本地 metadata 没有章节信息'
  }
}

async function requestChapterImageCheck({ comicPathWord, chapterUuid, chapterTitle, button }) {
  if (!comicPathWord || !chapterUuid) return
  try {
    setLoading(button, true)
    await api('/api/image-check/chapter', {
      method: 'POST',
      body: JSON.stringify({ comicPathWord, chapterUuid, chapterTitle }),
    })
    button.textContent = '检查中'
    await refreshDownloadedState()
    if (currentDownloadedComicPathWord === comicPathWord) {
      loadDownloadedComic(comicPathWord).catch(() => {})
    }
  } catch (error) {
    alert(error.message)
  } finally {
    setTimeout(() => {
      button.disabled = false
      button.textContent = '检查'
    }, 800)
  }
}

async function openChapterViewer({ comicPathWord, chapterUuid, title, comicTitle }) {
  if (!comicPathWord || !chapterUuid) return
  const activeView = els.views.find((view) => view.classList.contains('active'))?.id
  if (activeView && activeView !== 'viewer-view') viewerReturnView = activeView
  viewerState = { comicPathWord, chapterUuid, title, comicTitle, returnView: viewerReturnView }
  showView('viewer-view')
  els.viewerBack.disabled = false
  els.viewerPrev.disabled = true
  els.viewerNext.disabled = true
  els.viewerRefresh.disabled = false
  els.viewerImmersive.disabled = true
  if (els.viewerWidthAdjust) els.viewerWidthAdjust.disabled = true
  els.viewerTitle.textContent = title || chapterUuid
  els.viewerMeta.textContent = '加载图片中...'
  exitWidthAdjust({ apply: false })
  els.viewerImages.className = 'viewer-grid'
  els.viewerImages.innerHTML = ''
  els.viewerImages.classList.remove('long-strip-viewer')
  applyStoredImageWidth(els.viewerImages)
  retireImageBatch(viewerBatch)   // 上一章的兜底定时器不能再往这个容器里塞图
  viewerBatch = createImageBatch({
    container: els.viewerImages,
    onMeta: (rendered, total) => {
      els.viewerMeta.textContent = `${viewerState?.sourceText || '图片'} · ${rendered}/${total} 张图`
    },
    altFor: (image, index) => `${viewerState?.title || viewerState?.chapterUuid || 'chapter'} ${Number(image.index ?? index) + 1}`,
  })

  try {
    const params = new URLSearchParams({
      comicPathWord,
      chapterUuid,
      token: els.token.value.trim(),
    })
    const data = await api(`/api/chapter-images?${params}`)
    const sourceText = data.source === 'local' ? '本地' : '远端预览'
    const resolvedTitle = data.title || title || chapterUuid
    viewerState = { ...viewerState, title: resolvedTitle, sourceText, totalImages: data.count || 0, navigation: data.navigation || {} }
    els.viewerTitle.textContent = resolvedTitle
    els.viewerPrev.disabled = !viewerState.navigation?.prev
    els.viewerNext.disabled = !viewerState.navigation?.next
    els.viewerMeta.textContent = `${sourceText} · 0/${data.count || 0} 张图`
    els.viewerImages.innerHTML = ''
    viewerBatch.images = data.images || []
    appendImageBatch(viewerBatch)
    els.viewerImmersive.disabled = !viewerBatch.images.length
    if (els.viewerWidthAdjust) els.viewerWidthAdjust.disabled = !viewerBatch.images.length
    // 沉浸态下切章是异步重渲染的，控制条上的章节信息要跟着走
    syncGalleryImmersive()
    if (viewerBatch.images.length && !galleryImmersive && immersivePref('viewer')) {
      enterGalleryImmersive(viewerImmersiveOptions(false))
    }
    if (!viewerBatch.images.length) {
      els.viewerImages.className = 'viewer-grid empty-panel'
      els.viewerImages.textContent = '没有图片'
    }
    recordReadingProgress({
      comicPathWord,
      comicTitle: comicTitle || viewerState.comicTitle || '',
      chapterUuid,
      chapterTitle: resolvedTitle,
    }).catch(() => {})
  } catch (error) {
    els.viewerPrev.disabled = true
    els.viewerNext.disabled = true
    els.viewerImages.className = 'viewer-grid empty-panel'
    els.viewerImages.textContent = error.message
    els.viewerMeta.textContent = '加载失败'
  }
}

function openAdjacentViewer(direction) {
  const target = viewerState?.navigation?.[direction]
  if (!target) return
  openChapterViewer({
    comicPathWord: viewerState.comicPathWord,
    chapterUuid: target.chapterUuid,
    title: target.title,
    comicTitle: viewerState.comicTitle,
  })
}

async function loadReadingProgress() {
  readingProgress = await api('/api/reading-progress')
  applyReadingColors()
}

async function recordReadingProgress(payload) {
  const progress = await api('/api/reading-progress', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  readingProgress[progress.comicPathWord] = progress
  applyReadingColors(payload.comicPathWord, payload.chapterUuid)
  if (document.querySelector('#downloaded-view')?.classList.contains('active')) renderDownloaded(downloaded)
}

function applyReadingColors(comicPathWord = '', chapterUuid = '') {
  const selectorUuid = globalThis.CSS?.escape ? CSS.escape(chapterUuid) : ''
  const chapters = comicPathWord && chapterUuid
    ? (selectorUuid ? [...document.querySelectorAll(`.chapter input[value="${selectorUuid}"]`)] : [...document.querySelectorAll('.chapter input[type="checkbox"]')].filter((input) => input.value === chapterUuid))
    : [...document.querySelectorAll('.chapter input[type="checkbox"]')]
  for (const input of chapters) {
    const row = input.closest('.chapter')
    if (!row) continue
    const rowComicPathWord = comicPathWord || currentComicPathWord || currentDownloadedComicPathWord
    const isRead = readChapterSet(rowComicPathWord).has(input.value)
    row.classList.toggle('read-chapter', isRead)
    row.classList.toggle('unread-chapter', !isRead)
  }
}

// 图片分批渲染：图片浏览 tab（老模式）和媒体库图集（新模式）共用同一套。
// container 是放 img 的容器，onMeta 负责把「已渲染/总数」写到各自的信息栏。
function createImageBatch({ container, onMeta, altFor }) {
  return { container, onMeta, altFor, images: [], rendered: 0, sentinel: null, active: null, retired: false }
}

// 换章/换内容类型时必须退役旧批次：每张图都挂着 15s 兜底定时器（视口外的
// lazy 图不会触发 load，只能靠它推进度），闭包抓着旧 batch。不退役的话这些
// 定时器到点会继续续批、继续调 onMeta —— 实测 EPUB 正文页顶上会出现
// 「图集测试 · 25/30 张图」。
function retireImageBatch(batch) {
  if (!batch) return
  batch.retired = true
  batch.active = null
}

function currentViewerBatchSize() {
  return Math.max(1, Math.min(50, Math.floor(Number(viewerBatchSize || 5))))
}

function appendImageBatch(batch) {
  if (!batch || batch.retired || !batch.images.length) return
  if (batch.sentinel) {
    batch.sentinel.remove()
    batch.sentinel = null
  }
  const size = currentViewerBatchSize()
  const start = batch.rendered
  const end = Math.min(batch.images.length, start + size)
  const round = {
    total: end - start,
    done: 0,
    triggered: false,
  }
  batch.active = round
  for (const [offset, image] of batch.images.slice(start, end).entries()) {
    const index = start + offset
    const img = document.createElement('img')
    img.src = image.url
    img.alt = batch.altFor(image, index)
    img.loading = 'lazy'
    img.decoding = 'async'
    img.fetchPriority = index < size ? 'high' : 'auto'
    let settled = false
    const markDone = () => {
      if (settled) return
      settled = true
      applyImageBatchLayout(batch, img)
      markImageBatchDone(batch, round)
    }
    img.addEventListener('load', markDone, { once: true })
    img.addEventListener('error', markDone, { once: true })
    // 兜底：某张图卡住时别把整批的进度堵死
    setTimeout(markDone, 15000)
    batch.container.append(img)
  }
  batch.rendered = end
  batch.onMeta(batch.rendered, batch.images.length)
  if (batch.rendered < batch.images.length) attachImageBatchSentinel(batch)
}

function applyImageBatchLayout(batch, img) {
  if (!img.naturalWidth || !img.naturalHeight) return
  const displayWidth = Math.min(img.naturalWidth, 980)
  img.style.maxWidth = `${displayWidth}px`
  img.style.width = `min(100%, ${displayWidth}px)`
  const isLongStrip = img.naturalHeight / Math.max(img.naturalWidth, 1) >= 4
  img.classList.toggle('long-strip-image', isLongStrip)
  if (isLongStrip) batch.container.classList.add('long-strip-viewer')
}

function markImageBatchDone(batch, round) {
  if (!round || round !== batch.active) return
  round.done += 1
  if (!round.triggered && round.done / Math.max(round.total, 1) >= 0.8 && batch.rendered < batch.images.length) {
    round.triggered = true
    appendImageBatch(batch)
  }
}

function attachImageBatchSentinel(batch) {
  batch.sentinel = document.createElement('div')
  batch.sentinel.className = 'viewer-sentinel'
  batch.sentinel.textContent = '加载更多'
  batch.sentinel.addEventListener('click', () => appendImageBatch(batch))
  batch.container.append(batch.sentinel)
}

function renderJobs() {
  els.jobs.innerHTML = ''
  const visible = jobs.filter((job) => !['completed', 'superseded'].includes(job.status) && !job.deleted)
  const sorted = [...visible].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  for (const job of sorted) {
    const total = Math.max(job.totalImages || job.totalChapters || 1, 1)
    const done = job.totalImages ? job.doneImages : job.doneChapters
    const pct = Math.min(100, Math.round((done / total) * 100))
    const title = job.comicTitle || job.comicPathWord || job.id
    const tip = `${title}\n${job.status} · ${job.message || ''}\n章节 ${job.doneChapters}/${job.totalChapters} · 图片 ${job.doneImages}/${job.totalImages || '?'}`
    const el = document.createElement('article')
    el.className = `job ${job.status}`
    el.title = tip
    el.innerHTML = `
      <strong>${escapeHtml(title)}</strong>
      <div class="muted">${escapeHtml(job.status)} · ${escapeHtml(job.message || '')}</div>
      <div class="bar"><span style="width:${pct}%"></span></div>
      <div class="muted">章节 ${job.doneChapters}/${job.totalChapters} · 图片 ${job.doneImages}/${job.totalImages || '?'}</div>
    `
    els.jobs.append(el)
  }
  if (sorted.length === 0) els.jobs.innerHTML = '<p class="muted">暂无任务</p>'
  renderTaskList()
}

function imageStatusSummary(images = []) {
  const counts = { pending: 0, running: 0, completed: 0, failed: 0 }
  for (const image of images) {
    const status = image?.status || 'pending'
    counts[status] = (counts[status] || 0) + 1
  }
  return counts
}

function renderTaskList() {
  if (!els.taskList) return
  const keyword = (els.taskSearch?.value || '').trim().toLowerCase()
  const status = els.taskStatusFilter?.value || 'all'
  const filtered = jobs
    .filter((job) => !job.deleted)
    .filter((job) => status === 'all' || job.status === status)
    .filter((job) => {
      if (!keyword) return true
      return [
        job.id,
        job.batchId,
        job.retryOf,
        job.supersededBy,
        job.comicTitle,
        job.comicPathWord,
        job.chapterTitle,
        job.chapterUuid,
        ...(job.chapterUuids || []),
        job.status,
        job.stage,
        stageLabels[job.stage],
        job.message,
        ...(job.images || []).flatMap((image) => [image.index, image.status, image.error]),
      ].join(' ').toLowerCase().includes(keyword)
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))

  els.taskList.classList.toggle('empty-panel', filtered.length === 0)
  els.taskList.innerHTML = ''
  for (const job of filtered) {
    const title = job.chapterTitle || job.chapterUuid || job.chapterUuids?.[0] || '章节'
    const total = Math.max(job.totalImages || job.totalChapters || 1, 1)
    const done = job.totalImages ? job.doneImages : job.doneChapters
    const pct = Math.min(100, Math.round((done / total) * 100))
    const imageCounts = imageStatusSummary(job.images || [])
    const failedImages = (job.images || []).filter((image) => image.status === 'failed')
    const stageText = stageLabels[job.stage] || job.stage || '创建完成'
    const failedText = failedImages.length > 0
      ? ` · 失败图片 ${failedImages.map((image) => `#${image.index}`).slice(0, 8).join(', ')}${failedImages.length > 8 ? '...' : ''}`
      : ''
    const relationText = [
      job.retryOf ? `重试自 ${job.retryOf}` : '',
      job.supersededBy ? `已由 ${job.supersededBy} 重试` : '',
    ].filter(Boolean).join(' · ')
    const row = document.createElement('article')
    row.className = `task-row ${job.status}`
    row.innerHTML = `
      <div class="task-main">
        <strong>${escapeHtml(job.comicTitle || job.comicPathWord || job.id)}</strong>
        <span title="${escapeHtml(title)}">${escapeHtml(title)}</span>
        <small>${escapeHtml(job.chapterUuid || job.chapterUuids?.[0] || '')}</small>
      </div>
      <div class="task-state">
        <span><span class="badge">${escapeHtml(job.status)}</span> <span class="badge">${escapeHtml(stageText)}</span></span>
        <span>${escapeHtml(job.message || '')}</span>
        <div class="bar"><span style="width:${pct}%"></span></div>
        <small>章节 ${job.doneChapters}/${job.totalChapters} · 图片 ${job.doneImages}/${job.totalImages || '?'} · pending ${imageCounts.pending || 0} · running ${imageCounts.running || 0} · done ${imageCounts.completed || 0} · failed ${imageCounts.failed || 0}${escapeHtml(failedText)}${relationText ? ` · ${escapeHtml(relationText)}` : ''} · ${escapeHtml(job.updatedAt || '')}</small>
      </div>
      <div class="task-actions">
        <button class="danger" type="button">删除</button>
      </div>
    `
    row.querySelector('button').addEventListener('click', () => deleteTask(job.id))
    els.taskList.append(row)
  }
  if (filtered.length === 0) els.taskList.textContent = '暂无任务'
}

async function deleteTask(id) {
  if (!id) return
  await api(`/api/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' })
  jobs = jobs.filter((job) => job.id !== id)
  renderJobs()
}

function renderInventoryUpdate(update) {
  const wasRunning = inventoryUpdate?.status === 'running'
  inventoryUpdate = update
  if (!update) {
    els.inventoryProgress.classList.add('hidden')
    els.downloadedUpdate.disabled = false
    stopInventoryPolling()
    return
  }

  const total = Math.max(Number(update.total || 0), 0)
  const current = Math.min(Number(update.current || 0), total)
  const pct = total > 0 ? Math.round((current / total) * 100) : (update.status === 'completed' ? 100 : 0)
  const scopeText = update.scope === 'allGroups' ? '全部分组' : '仅已下载分组'
  const groupText = update.groupTotal === null || update.groupTotal === undefined || Number(update.groupTotal) <= 0
    ? '?/?'
    : `${update.groupCurrent || 0}/${update.groupTotal || 0}`
  const chapterDownloaded = update.aggregateChapterDownloaded || update.chapterDownloaded || 0
  const chapterTotal = update.aggregateChapterTotal || update.chapterTotal
  const pendingChapters = update.aggregatePendingChapters || update.pendingChapters || 0
  const chapterText = Number(chapterTotal) > 0 ? `${chapterDownloaded}/${chapterTotal}` : `${chapterDownloaded}/?`
  els.inventoryProgress.classList.remove('hidden')
  els.inventoryProgressBar.style.width = `${pct}%`
  els.inventoryProgressText.textContent = total > 0
    ? `${update.message || '更新库存'} · ${scopeText} · 漫画 ${current}/${total} · 分组 ${groupText} · 章节 ${chapterText} · 待下载 ${pendingChapters} · 新任务 ${update.created || 0} · 跳过 ${update.skipped || 0}`
    : `${update.message || '更新库存'} · ${scopeText} · 本地库存 0 部`
  els.inventoryProgress.title = (update.errors || [])
    .map((item) => `${item.title || item.comicPathWord}: ${item.error}`)
    .join('\n')
  els.downloadedUpdate.dataset.text ||= '更新库存'
  els.downloadedUpdate.disabled = update.status === 'running'
  els.downloadedUpdate.textContent = update.status === 'running' ? '更新中...' : els.downloadedUpdate.dataset.text
  if (update.status === 'running') {
    startInventoryPolling()
  } else {
    stopInventoryPolling()
    if (wasRunning) scheduleDownloadedRefreshIfActive(0)
  }
}

function startInventoryPolling() {
  if (inventoryPollTimer) return
  inventoryPollTimer = setInterval(async () => {
    try {
      renderInventoryUpdate(await api('/api/inventory-update'))
    } catch {
      // SSE is the primary path; polling is only a fallback.
    }
  }, 1000)
}

function stopInventoryPolling() {
  if (!inventoryPollTimer) return
  clearInterval(inventoryPollTimer)
  inventoryPollTimer = null
}

async function loadComic(pathWord, target = 'search', title = '') {
  if (!pathWord) return
  const panel = comicPanel(target)
  const requestKey = `${target}:${pathWord}:${Date.now()}:${Math.random().toString(16).slice(2)}`
  latestComicRequest[target] = requestKey
  currentComicPathWord = pathWord
  currentComicTarget = target
  selectedComicByTarget[target] = { pathWord, title: title || pathWord }
  panel.title.textContent = title || pathWord
  panel.refresh.disabled = false
  panel.download.disabled = true
  panel.downloadAll.disabled = true
  panel.chapters.classList.remove('empty-panel')
  panel.chapters.innerHTML = '<p class="muted">加载章节中...</p>'
  try {
    setLoading(panel.refresh, true)
    const data = await api(`/api/comic/${encodeURIComponent(pathWord)}`)
    if (latestComicRequest[target] !== requestKey) return
    renderComic(data, target)
  } catch (error) {
    if (latestComicRequest[target] !== requestKey) return
    renderChapterLoadError({ target, pathWord, title: title || pathWord, message: error.message })
  } finally {
    if (latestComicRequest[target] === requestKey) setLoading(panel.refresh, false)
  }
}

async function refreshDownloadedState() {
  downloaded = await api('/api/downloaded')
}

async function loadConfig() {
  applyConfig(await api('/api/config'))
}

// 把服务端配置应用到页面（启动接口 /api/library/boot 也带着配置，不用再单独取一次）
function applyConfig(config) {
  appConfig = config
  els.configToken.value = config.token || els.token.value.trim() || ''
  if (config.token && !els.token.value) {
    els.token.value = config.token
    localStorage.setItem('copymanga.token', config.token)
  }
  els.configDownloadDir.value = config.downloadDir
  els.configMetadataDir.value = config.metadataDir
  els.configDownloadFormat.value = config.downloadFormat
  els.configEnablePickedSyncGuard.checked = config.enablePickedComicSyncGuard
  els.configComicDirFmt.value = config.comicDirFmt
  els.configChapterDirFmt.value = config.chapterDirFmt
  els.configApiDomainMode.value = config.apiDomainMode
  els.configCustomApiDomain.value = config.customApiDomain
  els.configEnableFileLogger.checked = config.enableFileLogger
  els.configChapterConcurrency.value = config.chapterConcurrency
  els.configChapterDownloadIntervalSec.value = config.chapterDownloadIntervalSec
  if (els.configJobPollIntervalMs) els.configJobPollIntervalMs.value = config.jobPollIntervalMs
  jobPollIntervalMs = Number(config.jobPollIntervalMs) || jobPollIntervalMs
  applyJobPolling()
  els.configImgConcurrency.value = config.imgConcurrency
  els.configImgDownloadIntervalSec.value = config.imgDownloadIntervalSec
  viewerBatchSize = config.viewerImageBatchSize || 5
  els.configViewerImageBatchSize.value = viewerBatchSize
  els.configSiteTheme.value = config.siteTheme || 'light'
  applySiteTheme(els.configSiteTheme.value)
  els.configReadColor.value = config.readColor || '#ecfdf3'
  els.configUnreadColor.value = config.unreadColor || '#fff7ed'
  document.documentElement.style.setProperty('--read-color', els.configReadColor.value)
  document.documentElement.style.setProperty('--unread-color', els.configUnreadColor.value)
  els.configUpdateDownloadedComicsIntervalSec.value = config.updateDownloadedComicsIntervalSec
  els.configMediaStreamApiBase.value = config.mediaStreamApiBase || ''
  els.configMediaManagedBasePath.value = config.mediaManagedBasePath || ''
  els.configMediaStreamBasePath.value = config.mediaStreamBasePath || ''
  els.configEpubTtsApiBase.value = config.epubTtsApiBase || ''
  els.configEpubTtsSpeakerAudio.value = config.epubTtsSpeakerAudio || ''
  els.configEpubTtsPromptAudio.value = config.epubTtsPromptAudio || ''
  els.configEpubTtsPromptText.value = config.epubTtsPromptText || ''
  els.configEpubTtsVoice.value = config.epubTtsVoice || ''
  els.configEpubTtsGptModel.value = config.epubTtsGptModel || ''
  els.configEpubTtsSovitsModel.value = config.epubTtsSovitsModel || ''
  els.configEpubTtsTextLanguage.value = config.epubTtsTextLanguage || ''
  els.configEpubTtsPromptLanguage.value = config.epubTtsPromptLanguage || ''
  els.configEpubTtsReplacements.value = config.epubTtsTextReplacements || ''
  els.configEpubTtsRules.value = formatEpubTtsRules(config.epubTtsRules)
  els.configEpubTtsMaxConcurrency.value = config.epubTtsMaxConcurrency || 1
  els.configEpubTtsBatchMaxSentences.value = config.epubTtsBatchMaxSentences || 5
  els.configEpubTtsBatchMaxChars.value = config.epubTtsBatchMaxChars || 200
  els.configGalTtsEnabled.checked = config.galTtsEnabled === true
  els.configGalTtsRules.value = formatEpubTtsRules(config.galTtsRules)
  els.configGalTtsLookahead.value = config.galTtsLookahead ?? 6
  els.configGalTranslateEnabled.checked = config.galTranslateEnabled === true
  els.configGalTranslateApiBase.value = config.galTranslateApiBase || ''
  els.configGalTranslateApiKey.value = config.galTranslateApiKey || ''
  els.configGalTranslateModel.value = config.galTranslateModel || 'sakura'
  els.configGalTranslateSource.value = config.galTranslateSourceLanguage || 'ja'
  els.configGalTranslateTarget.value = config.galTranslateTargetLanguage || 'zh'
  els.configGalTranslatePrompt.value = config.galTranslatePrompt || ''
  els.configGalTranslateBatch.value = config.galTranslateBatchSize || 15
  els.configGalTranslateColor.value = config.galTranslateColor || ''
  els.configGalTranslateContext.value = config.galTranslateContextSize ?? 2
  els.configGalTranslateConcurrency.value = config.galTranslateMaxConcurrency || 1
  els.configGalTranslateLookahead.value = config.galTranslateLookahead ?? 40
  els.configGalTranslateTimeout.value = config.galTranslateTimeoutMs || 120000
  els.configGalTranslateRetry.value = config.galTranslateRetryCount ?? 2
  els.configMediaImportSourceRoots.value = config.mediaImportSourceRoots || ''
  els.configTextSectionChars.value = config.textSectionChars > 0 ? String(config.textSectionChars) : ''
  els.configMediaSubtitleExtensions.value = config.mediaSubtitleExtensions || defaultMediaSubtitleExtensions
  els.configMediaNewTabRules.value = formatNewTabRules(config.mediaOpenInNewTabRules)
  els.configLibraryDirectOpenRules.value = formatNewTabRules(config.libraryDirectOpenRules)
  els.configTagSearchNewTabRules.value = formatNewTabRules(config.tagSearchOpenInNewTabRules)
  els.configMediaCloseNewTabOnBack.checked = config.mediaCloseNewTabOnBack !== false
  if (els.configLibraryThumbFirstBatch) {
    els.configLibraryThumbFirstBatch.value = config.libraryThumbFirstBatch ?? 30
    els.configLibraryThumbBatch.value = config.libraryThumbBatch ?? 60
    els.configLibraryThumbConcurrency.value = config.libraryThumbConcurrency ?? 6
    els.configLibraryThumbConcurrencyHidden.value = config.libraryThumbConcurrencyHidden ?? 2
    els.configThreadPoolSize.value = config.threadPoolSize ?? 16
  }
  els.configArchiveCacheDir.value = config.archiveCacheDir || ''
  els.configVndbIndexUrl.value = config.vndbIndexUrl ?? ''
  els.configVndbDumpUrl.value = config.vndbDumpUrl || ''
  els.configVndbDumpDir.value = config.vndbDumpDir || ''
  els.configAnidbDumpUrl.value = config.anidbDumpUrl || ''
  els.configAnidbDumpDir.value = config.anidbDumpDir || ''
  mediaTagDisplayKeys = Array.isArray(config.mediaTagDisplayKeys) ? config.mediaTagDisplayKeys : []
  els.configExportDir.value = config.exportDir
  els.configExportDirFmt.value = config.exportDirFmt
  els.configMergePdfFmt.value = config.mergePdfFmt
  els.configCreatePdfConcurrency.value = config.createPdfConcurrency
  els.configEnableMergePdf.checked = config.enableMergePdf
  els.configExportSkipMode.value = config.exportSkipMode
  renderMediaImportProfileConfig()
}

els.login.addEventListener('click', async () => {
  try {
    setLoading(els.login, true)
    const data = await api('/api/login', {
      method: 'POST',
      body: JSON.stringify({ username: els.username.value, password: els.password.value }),
    })
    const token = data.token || data.results?.token
    if (!token) throw new Error('登录成功但响应里没有 token')
    els.token.value = token
    localStorage.setItem('copymanga.token', token)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.login, false)
  }
})

els.search.addEventListener('click', async () => {
  try {
    setLoading(els.search, true)
    const q = encodeURIComponent(els.keyword.value.trim())
    const data = await api(`/api/search?q=${q}&page=1`)
    await refreshDownloadedState()
    renderResults(data)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.search, false)
  }
})

els.tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    showView(tab.dataset.view)
    if (tab.dataset.view === 'discover-view') loadDiscover()
    if (tab.dataset.view === 'favorite-view') loadFavorite()
    if (tab.dataset.view === 'downloaded-view') loadDownloaded()
    if (tab.dataset.view === 'library-view') {
      // 点标签开出来的搜索页第一次进媒体库：一个启动请求取回配置 + 类型 + 列表（带进度）+ 元数据脚本，不再各取一次
      if (libraryTabIsNew && !libraryBooted) {
        libraryBooted = true
        loadLibraryBoot().catch((error) => alert(error.message))
      } else {
        loadLibraryTypes()
          .then(() => Promise.all([loadLibraryItems(), loadTagScripts()]))
          .catch((error) => alert(error.message))
      }
    }
    if (tab.dataset.view === 'history-view') {
      loadLibraryTypes().then(loadLibraryHistory).catch((error) => alert(error.message))
    }
    if (tab.dataset.view === 'tag-manager-view') {
      loadTagManager().catch((error) => alert(error.message))
    }
    if (tab.dataset.view === 'merge-view') {
      // 这里故意不重置 mergePage：从成员卡片点进视频会切走，再点回合并 tab 就是
      // 这条路径。重置的话每次回来都落到第 1 页，翻到第 3 页看的那组就找不着了。
      // tagScripts 是懒加载的——之前只有进媒体库 tab 才会拉，如果用户会话里
      // 从没点过媒体库、直接先点了合并，这里的 tag 脚本复选框会显示"暂无元数据
      // 脚本"（哪怕服务端其实有脚本，只是没人触发过那次请求）。跟媒体导入页
      // 用的是同一个防御性写法。
      if (!tagScripts.length) loadTagScripts().catch(() => {})
      Promise.all([loadMergeCandidates(), refreshAnidbDumpStatus()]).catch(() => {})
    }
    if (tab.dataset.view === 'media-import-view') loadMediaImportItems()
    if (tab.dataset.view === 'settings-view') loadConfig()
  })
})

async function loadFavorite() {
  try {
    setLoading(els.favoriteRefresh, true)
    const params = new URLSearchParams({
      page: '1',
      ordering: els.favoriteOrdering.value,
      token: els.token.value.trim(),
    })
    const data = await api(`/api/favorite?${params}`)
    await refreshDownloadedState()
    renderComicCards(els.favorites, data.list || [])
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.favoriteRefresh, false)
  }
}

async function loadDiscover() {
  try {
    setLoading(els.discoverRefresh, true)
    const params = new URLSearchParams({
      ordering: els.discoverOrdering.value,
      offset: String(discoverOffset),
      limit: els.discoverLimit.value,
    })
    if (els.discoverTheme.value) params.set('theme', els.discoverTheme.value)
    if (els.discoverRegion.value !== '') params.set('region', els.discoverRegion.value)
    if (els.discoverStatus.value !== '') params.set('status', els.discoverStatus.value)
    await refreshDownloadedState()
    renderDiscover(await api(`/api/comics?${params}`))
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.discoverRefresh, false)
  }
}

async function loadDownloaded({ silent = false } = {}) {
  try {
    if (!silent) setLoading(els.downloadedRefresh, true)
    renderDownloaded(await api(`/api/downloaded?${downloadedPageParams(downloadedPage)}`))
  } catch (error) {
    alert(error.message)
  } finally {
    if (!silent) setLoading(els.downloadedRefresh, false)
  }
}

function scheduleDownloadedRefreshIfActive(delay = 1200) {
  if (!document.querySelector('#downloaded-view')?.classList.contains('active')) return
  if (downloadedRefreshTimer) clearTimeout(downloadedRefreshTimer)
  downloadedRefreshTimer = setTimeout(() => {
    downloadedRefreshTimer = null
    loadDownloaded({ silent: true }).catch(() => {})
  }, Math.max(0, delay))
}

function downloadedPageParams(page = downloadedPage) {
  return new URLSearchParams({
    page: String(Math.max(1, Math.floor(Number(page) || 1))),
    limit: String(Math.max(1, Number(els.downloadedLimit.value || 10))),
    readFilter: els.downloadedReadFilter?.value || 'all',
    imageFilter: els.downloadedImageFilter?.value || 'all',
    keyword: els.downloadedKeyword?.value.trim() || '',
  })
}

async function loadDownloadedComic(pathWord, { refreshOnly = false } = {}) {
  if (!pathWord) return
  currentDownloadedComicPathWord = pathWord
  els.downloadedComicRefresh.disabled = false
  els.downloadedMarkAllRead.disabled = true
  if (!refreshOnly) {
    els.downloadedComicTitle.textContent = pathWord
    els.downloadedComicMeta.textContent = '读取本地 metadata...'
    els.downloadedChapters.className = 'chapters empty-panel'
    els.downloadedChapters.textContent = '加载章节中...'
    try {
      const local = await api(`/api/downloaded/comic/${encodeURIComponent(pathWord)}`)
      renderDownloadedComic(local, '本地 metadata')
    } catch (error) {
      els.downloadedComicMeta.textContent = `本地 metadata 读取失败：${error.message}`
    }
    return
  }

  try {
    setLoading(els.downloadedComicRefresh, true)
    const params = new URLSearchParams({
      refresh: '1',
      token: els.token.value.trim(),
    })
    const remote = await api(`/api/downloaded/comic/${encodeURIComponent(pathWord)}?${params}`)
    renderDownloadedComic(remote, '远端最新')
    await refreshDownloadedState()
    renderDownloaded(downloaded)
  } catch (error) {
    if (!refreshOnly) {
      els.downloadedComicMeta.textContent += ` · 获取最新失败：${error.message}`
    } else {
      alert(error.message)
    }
  } finally {
    setLoading(els.downloadedComicRefresh, false)
  }
}

function renderDownloadedComic(data, sourceText) {
  const comicPathWord = data.comic?.path_word || data.comic?.pathWord || data.path_word || currentDownloadedComicPathWord
  const title = data.comic?.name || data.name || comicPathWord
  const chapters = chapterPayloads(data)
  const localCount = data.downloadedInfo?.chapterCount ?? 0
  const totalCount = Object.values(data.groupsChapters || {})
    .reduce((total, chapters) => total + (Array.isArray(chapters) ? chapters.length : 0), 0)
  currentDownloadedComic = { comicPathWord, comicTitle: title, chapters }
  els.downloadedComicTitle.textContent = title
  els.downloadedComicMeta.textContent = `${sourceText} · 本地 ${localCount}/${totalCount || '?'} 章`
  els.downloadedMarkAllRead.disabled = chapters.length === 0
  renderChapterGroups(data, els.downloadedChapters, comicPathWord)
}

async function loadLibraryTypes() {
  applyLibraryTypes(await api('/api/library/types'))
}

function applyLibraryTypes(types) {
  libraryTypes = types
  const current = els.libraryType.value || 'all'
  const currentHistory = els.historyType?.value || 'all'
  const currentImport = els.mediaImportType.value || 'media'
  els.libraryType.innerHTML = '<option value="all">全部类型</option>'
  els.historyType.innerHTML = '<option value="all">全部类型</option>'
  els.mediaImportType.innerHTML = ''
  for (const type of libraryTypes) {
    const option = document.createElement('option')
    option.value = type.type
    option.textContent = type.label || type.type
    els.libraryType.append(option)
    const historyOption = option.cloneNode(true)
    els.historyType.append(historyOption)
    if (type.importable) {
      const importOption = document.createElement('option')
      importOption.value = type.type
      importOption.textContent = `${type.label || mediaImportTypeInfo[type.type]?.label || type.type}${mediaImportTypeInfo[type.type]?.deprecated ? '（已废弃）' : ''}`
      els.mediaImportType.append(importOption)
    }
  }
  els.libraryType.value = [...els.libraryType.options].some((option) => option.value === current) ? current : 'all'
  els.historyType.value = [...els.historyType.options].some((option) => option.value === currentHistory) ? currentHistory : 'all'
  els.mediaImportType.value = [...els.mediaImportType.options].some((option) => option.value === currentImport) ? currentImport : 'media'
  restoreLibraryState()
  updateMediaImportControls()
}

function restoreLibraryState() {
  if (libraryStateRestored) return
  libraryStateRestored = true
  // 从 #/library?… 路由启动：用路由里的条件（缺省 = 缺省值），不读 localStorage
  if (bootLibraryRoute) {
    const f = bootLibraryRoute.fields
    const trySet = (select, value) => { if (select && [...select.options].some((o) => o.value === value)) select.value = value }
    trySet(els.libraryType, f.type)
    trySet(els.libraryLimit, f.limit)
    trySet(els.librarySort, f.sort)
    trySet(els.librarySeriesSubtitle, f.seriesSubtitle)
    trySet(els.librarySourceProfile, f.sourceProfile)
    if (els.libraryTagSearch) els.libraryTagSearch.value = f.tag
    libraryPage = Math.max(1, Math.floor(Number(f.page)) || 1)
    // 路由里的页内匹配文字：填进框里，首批结果渲染完后跳到第一个命中（和手敲一致），不进 localStorage
    if (els.libraryFind && f.find) { els.libraryFind.value = f.find; libraryFindBootJump = true }
    return
  }
  let state = null
  try {
    state = JSON.parse(localStorage.getItem(LIBRARY_STATE_KEY) || 'null')
  } catch {
    state = null
  }
  if (!state || typeof state !== 'object') return
  const type = String(state.type || 'all')
  if (els.libraryType && [...els.libraryType.options].some((option) => option.value === type)) els.libraryType.value = type
  const limit = String(state.limit || '')
  if (els.libraryLimit && [...els.libraryLimit.options].some((option) => option.value === limit)) els.libraryLimit.value = limit
  const sort = String(state.sort || '')
  if (els.librarySort && [...els.librarySort.options].some((option) => option.value === sort)) els.librarySort.value = sort
  if (els.libraryTagSearch) els.libraryTagSearch.value = String(state.tag || '')
  if (els.librarySeriesSubtitle) els.librarySeriesSubtitle.value = String(state.seriesSubtitle || 'any')
  if (els.librarySourceProfile) els.librarySourceProfile.value = String(state.sourceProfile || '')
  libraryPage = Math.max(1, Math.floor(Number(state.page || 1)))
}

function saveLibraryState() {
  // 点标签开出来的新标签页不保存：localStorage 是所有标签页共享的，保存会冲掉主标签页的搜索状态
  if (libraryTabIsNew) return
  const state = {
    type: els.libraryType?.value || 'all',
    limit: Number(els.libraryLimit?.value || 10),
    sort: els.librarySort?.value || 'imported_desc',
    tag: els.libraryTagSearch?.value || '',
    seriesSubtitle: els.librarySeriesSubtitle?.value || 'any',
    sourceProfile: els.librarySourceProfile?.value || '',
    page: Math.max(1, Math.floor(Number(libraryPage || 1))),
  }
  localStorage.setItem(LIBRARY_STATE_KEY, JSON.stringify(state))
}

// 媒体库的查询条件。抽出来是因为「执行所有页」要用同一套条件逐页翻——
// 两边各拼一份的话，加了筛选条件只改一处，执行的就是另一批（看不见的那批）媒体。
function libraryQueryParams(page, limit) {
  const params = new URLSearchParams({
    type: els.libraryType.value || 'all',
    page: String(page),
    limit: String(limit),
    sort: els.librarySort?.value || 'imported_desc',
  })
  if (els.libraryTagSearch.value.trim()) params.set('tag', els.libraryTagSearch.value.trim())
  const seriesSubtitle = els.librarySeriesSubtitle?.value || 'any'
  if (seriesSubtitle !== 'any') params.set('seriesSubtitle', seriesSubtitle)
  const sourceProfileFilter = els.librarySourceProfile?.value || ''
  if (sourceProfileFilter) params.set('sourceProfile', sourceProfileFilter)
  return params
}

// 列表接口返回之后的处理：条目、分页、索引状态、每条附带的进度。启动接口（tab=new）和普通加载共用
function applyLibraryPayload(payload, limit) {
  libraryItems = pageItems(payload)
  const meta = pageMeta(payload, libraryPage, limit)
  libraryPage = meta.page
  libraryTotalPages = meta.totalPages
  libraryTotalItems = meta.total
  libraryIndexStatus = payload?.index || null
  // 卡片上的「继续：…」来自服务端按当前页条目附带的 history（以前页面要单独取 1000 条历史再按 key 对）
  for (const item of libraryItems) {
    const key = libraryKey(item.type, item.itemId)
    if (item.history) libraryHistoryByKey.set(key, { ...item.history, type: item.type, itemId: item.itemId })
    else libraryHistoryByKey.delete(key)
  }
  saveLibraryState()
  renderLibraryItems()
}

let libraryBooted = false

// 搜索页（tab=new）的启动：条件直接来自 URL（和 restoreLibraryState 用同一份），一个请求取回所有首屏要的东西。
// 控件上的选项要等类型列表到了才有，所以这里按 HTML 里写死的选项校验 limit / sort 等，不认识的用默认值（和 restoreLibraryState 的 trySet 一致）。
async function loadLibraryBoot() {
  const f = bootLibraryRoute.fields
  const valid = (select, value, fallback) => (select && [...select.options].some((option) => option.value === value) ? value : fallback)
  const limit = Number(valid(els.libraryLimit, f.limit, els.libraryLimit?.value || '10')) || 10
  const params = new URLSearchParams({
    type: f.type || 'all',
    page: String(Math.max(1, Math.floor(Number(f.page)) || 1)),
    limit: String(limit),
    sort: valid(els.librarySort, f.sort, 'imported_desc'),
  })
  if (f.tag.trim()) params.set('tag', f.tag.trim())
  const seriesSubtitle = valid(els.librarySeriesSubtitle, f.seriesSubtitle, 'any')
  if (seriesSubtitle !== 'any') params.set('seriesSubtitle', seriesSubtitle)
  if (f.sourceProfile) params.set('sourceProfile', f.sourceProfile)
  try {
    setLoading(els.libraryRefresh, true)
    const boot = await api(`/api/library/boot?${params}`)
    applyConfig(boot.config)
    applyLibraryTypes(boot.types)    // 里面会 restoreLibraryState：按 URL 把控件填好
    applyTagScripts(boot.tagScripts)
    libraryPage = Math.max(1, Math.floor(Number(f.page)) || 1)
    applyLibraryPayload(boot.items, Math.max(1, Number(els.libraryLimit?.value || limit)))
  } finally {
    setLoading(els.libraryRefresh, false)
  }
}

async function loadLibraryItems() {
  try {
    setLoading(els.libraryRefresh, true)
    const limit = Math.max(1, Number(els.libraryLimit?.value || 10))
    const params = libraryQueryParams(libraryPage, limit)
    applyLibraryPayload(await api(`/api/library/items?${params}`), limit)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.libraryRefresh, false)
  }
}

async function loadTagScripts({ reload = false } = {}) {
  const params = new URLSearchParams({ page: '1', limit: '1000' })
  if (reload) params.set('reload', '1')
  return applyTagScripts(await api(`/api/metadata-actions?${params}`))
}

function applyTagScripts(payload) {
  tagScripts = pageItems(payload)
  renderTagScriptPickers()
  return tagScripts
}

function renderTagScriptPickers() {
  renderTagScriptCheckboxes(els.mediaImportTagScripts, 'media-import-tag-script')
  renderTagScriptCheckboxes(els.libraryTagScripts, 'library-tag-script')
  renderTagScriptCheckboxes(els.mergeTagScripts, 'merge-tag-script')
  applyMediaImportProfile()
  updateLibraryMetadataActionButtons()
}

function renderTagScriptCheckboxes(container, name) {
  if (!container) return
  container.classList.remove('muted')
  container.innerHTML = ''
  const valid = tagScripts.filter((script) => !script.error)
  if (!valid.length) {
    container.classList.add('muted')
    container.textContent = '暂无元数据脚本'
    return
  }
  for (const script of valid) {
    const label = document.createElement('label')
    label.className = 'checkbox-line tag-script-option'
    label.innerHTML = `
      <input type="checkbox" name="${name}" value="${escapeHtml(script.id)}" ${script.defaultEnabled ? 'checked' : ''} />
      <span>${escapeHtml(script.name)} <small>v${escapeHtml(script.version)}</small></span>
    `
    container.append(label)
  }
}

function checkedTagScriptIds(name) {
  return [...document.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => input.value)
}

function filterTagScriptIdsByScope(actionIds, scope) {
  if (!scope) return actionIds
  const selected = new Set(actionIds)
  return tagScripts
    .filter((script) => selected.has(script.id) && Array.isArray(script.scope) && script.scope.includes(scope))
    .map((script) => script.id)
}

function pageItems(payload) {
  return Array.isArray(payload) ? payload : (Array.isArray(payload?.items) ? payload.items : [])
}

function pageMeta(payload, fallbackPage, fallbackLimit) {
  if (Array.isArray(payload)) {
    return {
      page: fallbackPage,
      limit: fallbackLimit,
      total: payload.length,
      totalPages: Math.max(1, Math.ceil(payload.length / Math.max(1, fallbackLimit))),
    }
  }
  return {
    page: Number(payload?.page || fallbackPage || 1),
    limit: Number(payload?.limit || fallbackLimit || 200),
    total: Number(payload?.total || 0),
    totalPages: Number(payload?.totalPages || 1),
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function loadTagManager({ reloadScripts = false } = {}) {
  try {
    setLoading(els.tagManagerRefresh, true)
    const keyword = String(els.tagManagerKeyword?.value || '').trim()
    const tagParams = new URLSearchParams({ page: String(tagManagerPage), limit: String(tagManagerPageSize) })
    if (keyword) tagParams.set('keyword', keyword)
    const scriptParams = new URLSearchParams({ page: String(tagScriptsPage), limit: String(tagScriptsPageSize) })
    if (reloadScripts) scriptParams.set('reload', '1')
    const jobParams = new URLSearchParams({ page: String(tagJobsPage), limit: String(tagJobsPageSize) })
    const [tagsPayload, scriptsPayload, jobsPayload] = await Promise.all([
      api(`/api/library/tags?${tagParams}`),
      api(`/api/metadata-actions?${scriptParams}`),
      api(`/api/metadata-jobs?${jobParams}`),
    ])
    const tagMeta = pageMeta(tagsPayload, tagManagerPage, tagManagerPageSize)
    tagCatalog = pageItems(tagsPayload)
    tagManagerPage = tagMeta.page
    tagManagerPageSize = tagMeta.limit
    tagManagerTotal = tagMeta.total
    tagManagerTotalPages = tagMeta.totalPages

    const scriptMeta = pageMeta(scriptsPayload, tagScriptsPage, tagScriptsPageSize)
    tagScripts = pageItems(scriptsPayload)
    tagScriptsPage = scriptMeta.page
    tagScriptsPageSize = scriptMeta.limit
    tagScriptsTotal = scriptMeta.total
    tagScriptsTotalPages = scriptMeta.totalPages
    renderTagScriptPickers()

    const jobMeta = pageMeta(jobsPayload, tagJobsPage, tagJobsPageSize)
    tagJobs = pageItems(jobsPayload)
    tagJobsPage = jobMeta.page
    tagJobsPageSize = jobMeta.limit
    tagJobsTotal = jobMeta.total
    tagJobsTotalPages = jobMeta.totalPages
    renderTagManager()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.tagManagerRefresh, false)
  }
}

function renderTagManager() {
  renderTagDisplayPriority()

  els.tagManagerTags.innerHTML = ''
  const visibleTags = tagCatalog
  if (els.tagManagerPageInfo) els.tagManagerPageInfo.textContent = `第 ${tagManagerPage} / ${tagManagerTotalPages} 页 · ${tagManagerTotal} 个`
  if (els.tagManagerFirst) els.tagManagerFirst.disabled = tagManagerPage <= 1
  if (els.tagManagerPrev) els.tagManagerPrev.disabled = tagManagerPage <= 1
  if (els.tagManagerNext) els.tagManagerNext.disabled = tagManagerPage >= tagManagerTotalPages
  for (const tag of visibleTags) {
    const card = document.createElement('article')
    card.className = 'card tag-manager-card'
    card.innerHTML = `
      <div class="card-body">
        <div class="card-title" title="${escapeHtml(tag.name)}">${escapeHtml(tag.name)}</div>
        <div class="library-card-meta">合集 ${tag.itemCount || 0} · 章节 ${tag.unitCount || 0}</div>
      </div>
    `
    card.addEventListener('click', (event) => {
      // 标签管理页的标签没有「所在条目的类型」（一个标签可能跨多种条目），只响应 Ctrl/⌘ 点击开新标签页
      if (event.ctrlKey || event.metaKey) {
        openLibraryRouteInNewTab({ ...currentLibrarySearchPresetFields(), tagSearch: `tag:"${String(tag.name || '').replace(/"/g, '\\"')}"` })
        return
      }
      showView('library-view')
      // 不加引号的话，tag 名里带空格会被搜索解析器（tag-store.mjs 的
      // parseTagQuery）在空格处截断——正则是 tag:\S+，遇到空格就停，
      // 剩下那半截会被当成一个无关的普通关键词，搜出来的结果就不对了。
      // 加引号走 tag:"[^"]+" 那条分支，整个值（含空格、冒号）原样当一个 token。
      // 转义写法和下面 tag-pill 点击那处（约 6510 行）保持一致，tag 名里
      // 万一真带双引号也不会把这个 token 提前截断。
      els.libraryTagSearch.value = `tag:"${String(tag.name || '').replace(/"/g, '\\"')}"`
      loadLibraryItems().catch((error) => alert(error.message))
    })
    els.tagManagerTags.append(card)
  }
  if (!tagCatalog.length) els.tagManagerTags.innerHTML = '<p class="muted">暂无 tag</p>'

  els.tagManagerScripts.innerHTML = ''
  const visibleScripts = tagScripts
  if (els.tagScriptsPageInfo) els.tagScriptsPageInfo.textContent = `第 ${tagScriptsPage} / ${tagScriptsTotalPages} 页 · ${tagScriptsTotal} 个`
  if (els.tagScriptsFirst) els.tagScriptsFirst.disabled = tagScriptsPage <= 1
  if (els.tagScriptsPrev) els.tagScriptsPrev.disabled = tagScriptsPage <= 1
  if (els.tagScriptsNext) els.tagScriptsNext.disabled = tagScriptsPage >= tagScriptsTotalPages
  for (const script of visibleScripts) {
    const configurable = script.actionType !== 'builtin'
    const card = document.createElement('article')
    card.className = `card tag-manager-card${script.error ? ' tag-script-error' : ''}`
    card.innerHTML = `
      <div class="card-body">
        <div class="card-title">${escapeHtml(script.name)}</div>
        <div class="library-card-meta">${escapeHtml(script.id)} · v${escapeHtml(script.version)}</div>
        <div class="library-card-meta">${escapeHtml(script.description || '')}</div>
        <div class="library-card-meta" ${configurable ? '' : 'hidden'}>配置：${escapeHtml(tagScriptConfigSummary(script))}</div>
        <div class="tag-script-config-actions" ${configurable ? '' : 'hidden'}>
          <button class="secondary tag-script-config-toggle" type="button">配置</button>
          <button class="secondary tag-script-config-reset" type="button" ${Object.keys(script.userOptions || {}).length ? '' : 'disabled'}>重置</button>
        </div>
        <div class="tag-script-config-editor" hidden>
          <textarea spellcheck="false">${escapeHtml(JSON.stringify(script.userOptions || {}, null, 2))}</textarea>
          <div class="tag-script-config-actions">
            <button class="tag-script-config-save" type="button">保存</button>
            <button class="secondary tag-script-config-cancel" type="button">取消</button>
          </div>
          <details class="tag-script-effective">
            <summary>默认配置 / 按类型查看生效配置</summary>
            <p class="muted">上面只写想改的项；可以用 <code>byType</code>（按条目类型）和 <code>byProfile</code>（按导入方案）分别覆盖，越具体越优先：默认 → 全局 → byType → byProfile。<code>"scriptEnabled": false</code> = 对这类条目不运行；<code>"scriptTagMap"</code> = 写入前统一标签（drop 丢掉前缀 / values 换值 / prefix 改前缀，"" = 去掉前缀 / rules 正则），可以放在 byType / byProfile 里只对某类条目生效（<code>script</code> 开头的键归服务端，不传给脚本）。${script.libraryTypes?.length ? ` 这个脚本只适用于：${escapeHtml(script.libraryTypes.join(' / '))}。` : ''}</p>
            <pre class="tag-script-defaults">${escapeHtml(JSON.stringify(script.defaultOptions || {}, null, 2))}</pre>
            <div class="tag-script-config-actions">
              <select class="tag-script-effective-type" title="条目类型"></select>
              <select class="tag-script-effective-profile" title="导入方案"></select>
              <button class="secondary tag-script-effective-run" type="button">查看生效配置</button>
            </div>
            <pre class="tag-script-effective-result" hidden></pre>
          </details>
        </div>
      </div>
    `
    const editor = card.querySelector('.tag-script-config-editor')
    const textarea = card.querySelector('textarea')
    card.querySelector('.tag-script-config-toggle')?.addEventListener('click', () => {
      editor.hidden = !editor.hidden
      // 脚本框是定高滚动区，展开的面板常落在框外，不滚一下看不见
      if (!editor.hidden) editor.scrollIntoView({ block: 'nearest' })
    })
    card.querySelector('.tag-script-config-cancel')?.addEventListener('click', () => {
      textarea.value = JSON.stringify(script.userOptions || {}, null, 2)
      editor.hidden = true
    })
    card.querySelector('.tag-script-config-save')?.addEventListener('click', async () => {
      await saveTagScriptConfig(script, textarea.value)
    })
    bindTagScriptEffectivePreview(card, script)
    card.querySelector('.tag-script-config-reset')?.addEventListener('click', async () => {
      if (!confirm(`重置 ${script.name} 的用户配置吗？`)) return
      await resetTagScriptConfig(script)
    })
    els.tagManagerScripts.append(card)
  }
  if (!tagScripts.length) els.tagManagerScripts.innerHTML = '<p class="muted">暂无元数据脚本，目录 /data/tag-scripts</p>'

  els.tagManagerJobs.innerHTML = ''
  const visibleJobs = tagJobs
  if (els.tagJobsPageInfo) els.tagJobsPageInfo.textContent = `第 ${tagJobsPage} / ${tagJobsTotalPages} 页 · ${tagJobsTotal} 个`
  if (els.tagJobsFirst) els.tagJobsFirst.disabled = tagJobsPage <= 1
  if (els.tagJobsPrev) els.tagJobsPrev.disabled = tagJobsPage <= 1
  if (els.tagJobsNext) els.tagJobsNext.disabled = tagJobsPage >= tagJobsTotalPages
  for (const job of visibleJobs) {
    const row = document.createElement('div')
    row.className = `job ${job.status}`
    const unitText = Array.isArray(job.unitIds) && job.unitIds.length ? `章节 ${job.unitIds.length}` : '合集全量'
    const resultText = summarizeMetadataJobResults(job)
    row.innerHTML = `
      <strong title="${escapeHtml(job.id || '')}">${escapeHtml(job.status)} · ${escapeHtml(job.type)}/${escapeHtml(job.itemId)}</strong>
      <span class="muted">${escapeHtml(unitText)} · ${escapeHtml((job.actionIds || job.scriptIds || []).join(', ') || '未记录脚本')}</span>
      <small>${escapeHtml([job.message || '', formatShortDate(job.updatedAt || job.createdAt)].filter(Boolean).join(' · '))}</small>
      ${(resultText || job.results?.some((result) => result.hasDetails)) ? `<details class="tag-job-details" data-job-id="${escapeHtml(job.id || '')}"><summary>详情</summary><pre>${escapeHtml(resultText || '加载详情...')}</pre></details>` : ''}
    `
    const details = row.querySelector('.tag-job-details')
    details?.addEventListener('toggle', () => {
      if (!details.open || details.dataset.loaded === '1') return
      loadTagJobDetails(details.dataset.jobId, details.querySelector('pre')).catch((error) => {
        const pre = details.querySelector('pre')
        if (pre) pre.textContent = error.message
      })
    })
    els.tagManagerJobs.append(row)
  }
  if (!tagJobs.length) els.tagManagerJobs.innerHTML = '<p class="muted">暂无元数据任务</p>'
}

async function loadTagJobDetails(jobId, pre) {
  if (!jobId || !pre) return
  pre.textContent = '加载详情...'
  const job = await api(`/api/metadata-jobs/${encodeURIComponent(jobId)}`)
  pre.textContent = summarizeMetadataJobResults(job) || '暂无详情'
  pre.closest('.tag-job-details')?.setAttribute('data-loaded', '1')
}

// 耗时：毫秒级太短看不出，分钟级又不想读一长串毫秒
function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return ''
  if (ms < 1000) return `${Math.round(ms)}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`
}

function clockOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('zh-CN', { hour12: false })
}

function summarizeMetadataJobResults(job) {
  const lines = []
  let totalMs = 0
  for (const result of job.results || []) {
    // 起止时刻都给：只给耗时的话看不出脚本之间的空档（排队、等限流）
    const span = [clockOf(result.startedAt), clockOf(result.finishedAt)].filter(Boolean).join('→')
    const elapsed = formatElapsed(result.elapsedMs)
    if (Number.isFinite(result.elapsedMs)) totalMs += result.elapsedMs
    const label = (span ? `[${span}] ` : '')
      + [result.actionId || result.scriptId, result.status, elapsed].filter(Boolean).join(' · ')
    const logs = Array.isArray(result.logs) ? result.logs : []
    const summary = [
      result.message || '',
      logs.length ? `日志:\n${logs.map((line) => `    ${line}`).join('\n')}` : '',
      Number.isFinite(result.itemTagCount) ? `合集 tag ${result.itemTagCount}` : '',
      Number.isFinite(result.unitTagCount) ? `章节 tag ${result.unitTagCount}` : '',
      result.details ? `详情: ${typeof result.details === 'string' ? result.details : JSON.stringify(result.details)}` : '',
      result.error ? `错误: ${result.error}` : '',
    ].filter(Boolean).join(' · ')
    lines.push([label, summary].filter(Boolean).join('\n  '))
  }
  if (lines.length > 1 && totalMs > 0) lines.push(`合计 ${lines.length} 个脚本 · ${formatElapsed(totalMs)}`)
  return lines.join('\n')
}

function tagDisplayKeyOf(tag = '') {
  const text = String(tag || '').trim()
  const index = text.indexOf(':')
  if (index >= 0) return `${text.slice(0, index + 1).trim()}`
  const cnIndex = text.indexOf('：')
  if (cnIndex >= 0) return `${text.slice(0, cnIndex + 1).trim()}`
  return text
}

function availableTagDisplayKeys() {
  return [...new Set([
    ...mediaTagDisplayKeys,
    ...tagCatalog.map((tag) => tagDisplayKeyOf(tag.name)).filter(Boolean),
  ])]
}

function renderTagDisplayPriority() {
  if (!els.tagDisplayPriority) return
  const keys = availableTagDisplayKeys()
  if (!keys.length) {
    els.tagDisplayPriority.innerHTML = '<p class="muted">暂无 tag key</p>'
    return
  }
  const selected = new Set(mediaTagDisplayKeys)
  els.tagDisplayPriority.innerHTML = `
    <div class="tag-display-top">
      <div class="tag-display-help">勾选后按这里的顺序优先展示，未选 tag 继续折叠。</div>
      <button class="tag-display-save" type="button">保存展示顺序</button>
    </div>
    <div class="tag-display-list">
      ${keys.map((key, index) => `
        <div class="tag-display-row" data-key="${escapeHtml(key)}">
          <label><input type="checkbox" ${selected.has(key) ? 'checked' : ''} /> <span>${escapeHtml(key)}</span></label>
          <button class="secondary tag-display-top-button" type="button" ${index === 0 ? 'disabled' : ''} title="置顶">⇧</button>
          <button class="secondary tag-display-up" type="button" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button class="secondary tag-display-down" type="button" ${index === keys.length - 1 ? 'disabled' : ''}>↓</button>
        </div>
      `).join('')}
    </div>
  `
  els.tagDisplayPriority.querySelectorAll('.tag-display-up').forEach((button) => {
    button.addEventListener('click', () => moveTagDisplayRow(button.closest('.tag-display-row'), -1))
  })
  els.tagDisplayPriority.querySelectorAll('.tag-display-top-button').forEach((button) => {
    button.addEventListener('click', () => moveTagDisplayRowToTop(button.closest('.tag-display-row')))
  })
  els.tagDisplayPriority.querySelectorAll('.tag-display-down').forEach((button) => {
    button.addEventListener('click', () => moveTagDisplayRow(button.closest('.tag-display-row'), 1))
  })
  els.tagDisplayPriority.querySelector('.tag-display-save')?.addEventListener('click', saveTagDisplayPriority)
}

function moveTagDisplayRow(row, delta) {
  if (!row) return
  const sibling = delta < 0 ? row.previousElementSibling : row.nextElementSibling
  if (!sibling) return
  if (delta < 0) row.parentElement.insertBefore(row, sibling)
  else row.parentElement.insertBefore(sibling, row)
  syncTagDisplayMoveButtons()
}

function moveTagDisplayRowToTop(row) {
  if (!row?.parentElement || row === row.parentElement.firstElementChild) return
  row.parentElement.insertBefore(row, row.parentElement.firstElementChild)
  syncTagDisplayMoveButtons()
}

function syncTagDisplayMoveButtons() {
  const rows = [...els.tagDisplayPriority.querySelectorAll('.tag-display-row')]
  rows.forEach((row, index) => {
    row.querySelector('.tag-display-top-button').disabled = index === 0
    row.querySelector('.tag-display-up').disabled = index === 0
    row.querySelector('.tag-display-down').disabled = index === rows.length - 1
  })
}

async function saveTagDisplayPriority() {
  const rows = [...els.tagDisplayPriority.querySelectorAll('.tag-display-row')]
  const keys = rows
    .filter((row) => row.querySelector('input')?.checked)
    .map((row) => row.dataset.key)
    .filter(Boolean)
  try {
    await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({ mediaTagDisplayKeys: keys }),
    })
    mediaTagDisplayKeys = keys
    renderTagDisplayPriority()
    renderLibraryItems()
    if (currentLibraryItem) renderLibraryUnits()
  } catch (error) {
    alert(error.message)
  }
}

// 配置页「按类型查看生效配置」：选条目类型 + 导入方案，让服务端按分层覆盖算出脚本实际拿到的配置。
// 查看的是已保存的配置；文本框里没保存的改动不算。
function bindTagScriptEffectivePreview(card, script) {
  const typeSelect = card.querySelector('.tag-script-effective-type')
  const profileSelect = card.querySelector('.tag-script-effective-profile')
  const result = card.querySelector('.tag-script-effective-result')
  if (!typeSelect || !profileSelect || !result) return
  const option = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text })
  // 类型列表在面板展开时再填：渲染脚本卡片时媒体库类型可能还没加载（直接打开标签管理页就是这样）
  const fillTypes = async () => {
    if (typeSelect.options.length > 1) return
    const types = libraryTypes.length ? libraryTypes : await api('/api/library/types').catch(() => [])
    typeSelect.replaceChildren(option('', '不指定类型'), ...types.map((entry) => option(entry.type, entry.label || entry.type)))
    syncProfiles()
  }
  typeSelect.replaceChildren(option('', '不指定类型'))
  card.querySelector('.tag-script-effective')?.addEventListener('toggle', (event) => { if (event.target.open) fillTypes() })
  const syncProfiles = () => {
    const type = typeSelect.value
    const profiles = Object.entries(mediaImportProfiles).filter(([, info]) => !type || (info.type || 'media') === type)
    profileSelect.replaceChildren(option('', '不指定导入方案'), ...profiles.map(([id, info]) => option(id, `${info.label || id}（${id}）`)))
  }
  syncProfiles()
  typeSelect.addEventListener('change', syncProfiles)
  card.querySelector('.tag-script-effective-run')?.addEventListener('click', async () => {
    const params = new URLSearchParams({ type: typeSelect.value, profile: profileSelect.value })
    try {
      const data = await api(`/api/tag-scripts/${encodeURIComponent(script.id)}/effective-options?${params}`)
      const head = [
        !data.applies ? `不适用：这个脚本只用于 ${data.libraryTypes.join(' / ')}` : '',
        data.applies && !data.enabled ? '已关闭：scriptEnabled 为 false，这类条目不会运行' : '',
        `套用的覆盖层：${data.layers.length ? data.layers.join(' → ') : '无（只有默认 + 全局）'}`,
      ].filter(Boolean).join('\n')
      result.textContent = `${head}\n${JSON.stringify(data.options, null, 2)}${data.tagMap ? `\n\n标签映射（scriptTagMap，写入前生效）：\n${JSON.stringify(data.tagMap, null, 2)}` : ''}`
    } catch (error) {
      result.textContent = `查询失败：${error.message}`
    }
    result.hidden = false
  })
}

function tagScriptConfigSummary(script) {
  const userCount = Object.keys(script.userOptions || {}).length
  const defaultCount = Object.keys(script.defaultOptions || {}).length
  if (userCount) return `用户覆盖 ${userCount} 项 / 默认 ${defaultCount} 项`
  if (defaultCount) return `默认 ${defaultCount} 项`
  return '无'
}

async function saveTagScriptConfig(script, raw) {
  let options
  try {
    options = JSON.parse(raw || '{}')
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error('配置必须是 JSON object')
  } catch (error) {
    alert(`配置 JSON 无效：${error.message}`)
    return
  }
  try {
    await api(`/api/metadata-actions/${encodeURIComponent(script.id)}/config`, {
      method: 'POST',
      body: JSON.stringify({ options }),
    })
    await loadTagManager({ reloadScripts: true })
  } catch (error) {
    alert(error.message)
  }
}

async function resetTagScriptConfig(script) {
  try {
    await api(`/api/metadata-actions/${encodeURIComponent(script.id)}/config`, { method: 'DELETE' })
    await loadTagManager({ reloadScripts: true })
  } catch (error) {
    alert(error.message)
  }
}

async function uploadTagScriptPackage() {
  const file = els.tagScriptUploadFile.files?.[0]
  if (!file) return alert('请选择 .tar.gz/.tgz/.zip 脚本包')
  const form = new FormData()
  form.append('file', file)
  try {
    setLoading(els.tagScriptUpload, true)
    const result = await apiForm('/api/metadata-actions/upload', form)
    els.tagScriptUploadFile.value = ''
    await loadTagManager({ reloadScripts: true })
    alert(`已安装 ${result.installed?.length || 0} 个脚本`)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.tagScriptUpload, false)
  }
}

async function loadMediaImportItems() {
  try {
    setLoading(els.mediaImportRefresh, true)
    if (!tagScripts.length) await loadTagScripts().catch(() => {})
    const type = els.mediaImportType.value || 'epub'
    // 压缩包图集：一个压缩包就是一个条目，没有「追加到已有合集」，不需要这个列表。
    // 更重要的是不能请求它：库有几十万条时，这个不分页的请求在索引没就绪时会扫描全库（服务无响应、响应体超限）。
    if (type === 'archive') {
      renderMediaImportItems([], { note: '压缩包图集：一个压缩包就是一个条目，导入时按文件自动建条目，没有「追加到已有合集」，这里不列出。去「媒体库」页查看。' })
      return
    }
    const items = await api(`/api/library/items?type=${encodeURIComponent(type)}`)
    renderMediaImportItems(items)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.mediaImportRefresh, false)
  }
}

function renderMediaImportItems(items, { note = '' } = {}) {
  const type = els.mediaImportType.value || 'epub'
  const info = mediaImportTypeInfo[type] || { label: type, unit: '个目录项', source: false }
  els.mediaImportItem.innerHTML = '<option value="">新建合集</option>'
  els.mediaImportItems.innerHTML = ''
  for (const item of items) {
    const option = document.createElement('option')
    option.value = item.itemId
    option.textContent = item.title
    option.dataset.title = item.title
    els.mediaImportItem.append(option)

    const card = document.createElement('article')
    card.className = 'card'
    card.innerHTML = `
      ${renderCover(item.cover, item.title)}
      <div class="card-body">
        <div class="card-title">${escapeHtml(item.title)}</div>
        <div class="muted">${escapeHtml(item.itemId)} · ${item.unitCount || 0} ${escapeHtml(info.unit)}</div>
      </div>
    `
    card.addEventListener('click', () => {
      els.mediaImportItem.value = item.itemId
      els.mediaImportTitle.value = item.title
      updateMediaImportMeta()
    })
    els.mediaImportItems.append(card)
  }
  if (items.length === 0) els.mediaImportItems.innerHTML = `<p class="muted">${note ? escapeHtml(note) : `暂无 ${escapeHtml(info.label)} 合集`}</p>`
  updateMediaImportMeta()
}

function updateMediaImportMeta() {
  const type = els.mediaImportType.value || 'epub'
  const info = mediaImportTypeInfo[type] || { label: type, source: false }
  const profile = mediaImportProfiles[els.mediaImportProfile.value] || mediaImportProfiles.custom
  const selected = els.mediaImportItem.selectedOptions?.[0]
  if (profile.batch) {
    els.mediaImportMeta.textContent = els.mediaImportSourcePath.value.trim()
      ? `RJ 批量导入会递归扫描来源目录，并把每个 RJ/VJ/BJ/EJ 目录导成独立媒体：${els.mediaImportSourcePath.value.trim()}`
      : 'RJ 批量导入会递归扫描来源目录，并把每个 RJ/VJ/BJ/EJ 目录导成独立媒体'
  } else if (els.mediaImportItem.value) {
    els.mediaImportTitle.value ||= selected?.dataset.title || selected?.textContent || ''
    els.mediaImportMeta.textContent = `本次导入会追加到已有合集：${selected?.textContent || els.mediaImportItem.value}`
  } else {
    els.mediaImportMeta.textContent = els.mediaImportTitle.value.trim()
      ? `本次导入会新建合集：${els.mediaImportTitle.value.trim()}`
      : `未选择已有合集时，会用合集名称新建一套 ${profile.filesLabel ? profile.label : info.label}`
  }
  if (info.source && els.mediaImportSourcePath.value.trim()) {
    els.mediaImportMeta.textContent += ` · 来源：${els.mediaImportSourcePath.value.trim()}`
  }
  if (info.deprecated || profile.deprecated) els.mediaImportMeta.textContent = `${DEPRECATED_EPUB_IMPORT_NOTICE} ${els.mediaImportMeta.textContent}`
}

function updateMediaImportControls() {
  const type = els.mediaImportType.value || 'epub'
  const info = mediaImportTypeInfo[type] || { label: type, accept: '', source: false }
  const profile = mediaImportProfiles[els.mediaImportProfile.value] || mediaImportProfiles.custom
  els.mediaImportFiles.accept = profile.accept || info.accept || ''
  els.mediaImportFilesLabel.firstChild.textContent = `${profile.filesLabel || info.label} 文件`
  els.mediaImportSubmit.textContent = profile.batch ? `批量导入 ${profile.label}` : `导入 ${profile.filesLabel ? profile.label : info.label}`
  els.mediaImportSourcePath.disabled = !info.source || Boolean(profile.noSource)
  els.mediaImportSourcePath.placeholder = info.source ? (profile.sourcePlaceholder || '/input/album 或 /input/movie.mp4') : (profile.noSource ? '' : 'EPUB 暂不支持路径导入')
  if (!info.source || profile.noSource) els.mediaImportSourcePath.value = ''
  els.mediaImportFiles.disabled = Boolean(profile.noSource)
  els.archiveJobPanel.hidden = !profile.archiveJob
  if (profile.migration) els.mediaImportSubmit.textContent = '开始迁移（dryRun 为 true 时只出报告）'
  els.mediaImportItem.disabled = Boolean(profile.batch)
  els.mediaImportTitle.disabled = Boolean(profile.batch)
  if (profile.batch) {
    els.mediaImportItem.value = ''
    els.mediaImportTitle.value = ''
  }
  renderMediaImportProfileConfig()
  updateMediaImportMeta()
}

function applyMediaImportProfile() {
  const profile = mediaImportProfiles[els.mediaImportProfile.value] || mediaImportProfiles.custom
  if (profile.type && [...els.mediaImportType.options].some((option) => option.value === profile.type)) {
    els.mediaImportType.value = profile.type
  }
  if (profile.sourcePlaceholder) els.mediaImportSourcePath.placeholder = profile.sourcePlaceholder
  updateMediaImportControls()
  const defaultScriptIds = new Set(mediaImportProfileDefaultActions())
  for (const input of document.querySelectorAll('input[name="media-import-tag-script"]')) {
    const script = tagScripts.find((item) => item.id === input.value)
    // 只认两个明确来源：脚本自己的 defaultEnabled，和方案里列出的 defaultMetadataActions。
    // 原先还有一套 scriptHints 子串模糊匹配，'subtitle' 会连 ai-subtitle-v1 /
    // ai-translate-subtitle-v1 一起勾上——这两个要调外部 ASR/LLM，必须用户自己勾。
    input.checked = profile.noDefaultScripts ? false : Boolean(script?.defaultEnabled || defaultScriptIds.has(input.value))
    // manifest 声明了 libraryTypes 的脚本，对别的类型灰掉（跑了服务端也只会跳过）
    const type = els.mediaImportType.value || profile.type || ''
    const types = Array.isArray(script?.libraryTypes) ? script.libraryTypes : []
    const applies = !type || !types.length || types.includes(type)
    input.disabled = !applies
    if (!applies) input.checked = false
    input.closest('label')?.setAttribute('title', applies ? '' : `只适用于 ${types.join(' / ')}`)
  }
}

// 方案配置的默认脚本：Gal 方案的配置可以是数组（多个游戏），取所有项的并集
function mediaImportProfileDefaultActions() {
  const current = currentMediaImportProfileConfig()
  const list = Array.isArray(current) ? current.flatMap((entry) => entry?.defaultMetadataActions || []) : current.defaultMetadataActions || []
  return [...new Set(list)]
}

function currentMediaImportProfileConfig() {
  const key = els.mediaImportProfile.value
  // 存的是数组（Gal 一次导入多个游戏）：原样返回，不和默认对象合并
  const saved = (appConfig?.mediaImportProfiles || {})[key]
  if (Array.isArray(saved)) return saved
  return {
    ...(defaultMediaImportProfiles[key] || {}),
    ...((appConfig?.mediaImportProfiles || {})[key] || {}),
  }
}

// Gal 导入页的「游戏」预设：选一个游戏点「刷新 json」，用这个游戏的模板（rootDir + adapters + config.game）整个替换方案 JSON 文本框
// （只动前端文本框）。一次导入多个游戏时，把各个模板复制进一个数组里：[ {…游戏 A…}, {…游戏 B…} ]。
// rootDir 沿用文本框里现有的（数组就取第一项的），自己改成这个游戏的目录。预设及下拉标签统一维护在 gal-import-presets.js。
for (const [value, preset] of Object.entries(GAL_PRESETS)) {
  els.galPreset.add(new Option(preset.label, value))
}

function refreshGalPresetJson() {
  const preset = GAL_PRESETS[els.galPreset.value]
  if (!preset) return
  let current = null
  try { current = JSON.parse(els.mediaImportProfileConfig.value || '{}') } catch { /* 文本框写坏了也能直接用模板替换 */ }
  const first = Array.isArray(current) ? current[0] : current
  const rootDir = (first && typeof first === 'object' && first.rootDir) || '/data/gal/游戏目录'
  els.mediaImportProfileConfig.value = JSON.stringify({ rootDir, adapters: [...preset.adapters], config: { game: { ...preset.game }, ...structuredClone(preset.config || {}) } }, null, 2)
}

const JSON_CONFIG_PROFILES = new Set(['rj-media', 'archive-gallery', 'lrr-init', 'gal-import', 'text-media'])

function renderMediaImportProfileConfig() {
  if (!els.mediaImportProfileConfig) return
  const key = els.mediaImportProfile.value
  const supported = JSON_CONFIG_PROFILES.has(key)
  els.mediaImportProfileConfig.closest('label').hidden = !supported
  els.mediaImportProfileConfigSave.hidden = !supported
  els.mediaImportProfileConfigReset.hidden = !supported
  els.galPresetRow.hidden = key !== 'gal-import'
  if (!supported) {
    els.mediaImportProfileConfig.value = ''
    return
  }
  els.mediaImportProfileConfig.value = JSON.stringify(currentMediaImportProfileConfig(), null, 2)
}

async function saveMediaImportProfileConfig(value) {
  const key = els.mediaImportProfile.value
  if (!JSON_CONFIG_PROFILES.has(key)) return
  const nextProfiles = {
    ...(appConfig?.mediaImportProfiles || {}),
    [key]: value,
  }
  appConfig = await api('/api/config', {
    method: 'POST',
    body: JSON.stringify({ mediaImportProfiles: nextProfiles }),
  })
  renderMediaImportProfileConfig()
}

// 只在成员 >1 时出现。紫色「字」角标表示本项无字幕但系列里有——
// 这是唯一值得单独提示的差异，其余情况卡片上的 字幕v1 tag 已经说明了。
// 可合并角标。只在条目的 workKey 确实构成分组（>=2 个条目）时出现，
// 点一下直接跳到合并页的那一组——否则你得自己记住 workKey 再去翻页找。
function renderMergeBadge(item) {
  const group = item.mergeGroup
  if (!group || group.count < 2) return ''
  const title = `可与另外 ${group.count - 1} 个条目合并（${group.key}），点击去合并页`
  return `<button class="library-merge-dot" type="button" data-work-key="${escapeHtml(group.key)}"
    title="${escapeHtml(title)}">合并 ${group.count}</button>`
}

// 媒体信息从 tag 里挑出来单独渲染。前缀和 media-info-v1 的默认配置对应；
// 脚本里改了前缀，这里也要跟着改，否则页面上找不到（所以那两个前缀默认别动）。
const MEDIA_INFO_RESOLUTION = '分辨率:'
const MEDIA_INFO_DURATION = '时长:'
// 分级标识。渲染 tag 里的实际值而不是写死 "18"，以后出现 restricted: 15 不用改代码。
const MEDIA_INFO_RESTRICTED = 'restricted:'

function pickTagValues(tags, prefix) {
  return (tags || [])
    .filter((tag) => String(tag).startsWith(prefix))
    .map((tag) => String(tag).slice(prefix.length).trim())
    .filter(Boolean)
}

// 媒体维度只显示分辨率，混装合集会有多个。超出一行就截断——用户明确说看不到也接受，
// 重点是别把卡片撑变形。
// 档位从高到低。非主流的 WxH 没有档位名，统一排在主流之后、彼此按像素数比。
const RESOLUTION_ORDER = ['4K', '1440P', '1080P', '720P', '576P', '480P', '360P']

function resolutionWeight(value) {
  const index = RESOLUTION_ORDER.indexOf(value)
  if (index >= 0) return RESOLUTION_ORDER.length - index
  const [w, h] = String(value).split('x').map(Number)
  return -1 - 1 / (((Number(w) || 0) * (Number(h) || 0)) + 1)
}

// 按「宽度预算」截断，不是按个数。实测只限个数不够：1080P 这种 4~5 字符的徽标
// 和 854x362 这种 8 字符的宽度差一倍，3 个长徽标照样占满 207px，把左边的
// 「N 个目录项」压到 48px 不可读。所以短档位记 1 分、非主流 WxH 记 2 分，总分 3 分封顶。
const MEDIA_INFO_BADGE_BUDGET = 3

function badgeCost(value) {
  return RESOLUTION_ORDER.includes(value) ? 1 : 2
}

function renderMediaInfoLine(tags) {
  const values = [...pickTagValues(tags, MEDIA_INFO_RESOLUTION)]
    .sort((a, b) => resolutionWeight(b) - resolutionWeight(a))
  // 总时长固定显示、永不折叠——它每个条目只有一个，折掉就白加了。
  // 但「固定」不等于「免费」：实测七档分辨率 + 999:59:59 会把左边的「N 个目录项」
  // 压到 26px 完全不可读。所以时长照常计费，只是从分辨率的预算里扣，
  // 让分辨率多折几个给它让位，而不是反过来。
  const duration = pickTagValues(tags, MEDIA_INFO_DURATION)[0] || ''
  const restricted = pickTagValues(tags, MEDIA_INFO_RESTRICTED)[0] || ''
  if (!values.length && !duration && !restricted) return ''
  const shown = []
  let budget = MEDIA_INFO_BADGE_BUDGET - (duration ? badgeCost(duration) : 0)
  for (const value of values) {
    const cost = badgeCost(value)
    // 至少显示一个：预算再紧也不能一个都不显示，那样整行只剩 +N 看不出是什么
    if (shown.length && cost > budget) break
    shown.push(value)
    budget -= cost
  }
  const rest = values.slice(shown.length)
  // 不依赖 tag 的存储顺序：那取决于脚本写入时的顺序和后续人工编辑，UI 自己排才稳定
  const badges = shown
    .map((value) => `<span class="mediainfo-badge" title="${escapeHtml(value)}">${escapeHtml(value)}</span>`)
    .join('')
  const more = rest.length
    ? `<span class="mediainfo-badge mediainfo-more" title="${escapeHtml(`还有 ${rest.join('、')}`)}">+${rest.length}</span>`
    : ''
  // 结尾的 "+" 是脚本标的：有章节没读出时长，这是个部分和
  const durationHint = duration.endsWith('+')
    ? `总时长 ${duration.slice(0, -1)}（部分章节无时长，实际更长）`
    : `总时长 ${duration}`
  const durationBadge = duration
    ? `<span class="mediainfo-badge mediainfo-duration" title="${escapeHtml(durationHint)}">${escapeHtml(duration)}</span>`
    : ''
  // 分级标识放最左，在分辨率之前。字号和内边距都比普通徽标小一圈，所以不计预算。
  // 实测它占 ~21px：最坏场景（3 档分辨率 + 时长 + 分级）左侧从 105px 降到 83px，
  // 刚好够放「1 个目录项」（84px）。再长的文案例如「12 个目录项 · 视频 12」(186px)
  // 本来就放不下——那是这一行固有的截断，不是分级标识带来的。
  const restrictedBadge = restricted
    ? `<span class="mediainfo-badge mediainfo-restricted" title="${escapeHtml(`分级 ${restricted}`)}">${escapeHtml(restricted)}</span>`
    : ''
  return `<span class="library-card-mediainfo">${restrictedBadge}${badges}${more}${durationBadge}</span>`
}

// 章节维度：分辨率 + 时长，放标题行右侧。没有就整个不渲染，不占位。
function renderUnitMediaInfo(tags) {
  const parts = [
    pickTagValues(tags, MEDIA_INFO_RESOLUTION)[0] || '',
    pickTagValues(tags, MEDIA_INFO_DURATION)[0] || '',
  ].filter(Boolean)
  if (!parts.length) return ''
  return `<span class="unit-mediainfo">${parts
    .map((value) => `<span class="mediainfo-badge" title="${escapeHtml(value)}">${escapeHtml(value)}</span>`)
    .join('')}</span>`
}

function renderSeriesBadges(item) {
  const series = item.series
  if (!series || series.count < 2) return ''
  const elsewhere = series.hasSubtitle && !series.selfHasSubtitle
  const dotTitle = elsewhere ? `同系列 ${series.count} 个，本项无字幕但系列中有` : `同系列 ${series.count} 个`
  return `
    <button class="library-series-dot${elsewhere ? ' elsewhere' : ''}" type="button" title="${escapeHtml(dotTitle)}">${series.count}</button>
  `
}

async function openSeriesModal(item) {
  const series = item.series
  if (!series || !els.seriesModal) return
  els.seriesModalTitle.textContent = `同系列 ${series.count} 个`
  els.seriesModalList.innerHTML = '<p class="muted">加载中…</p>'
  els.seriesModal.classList.remove('hidden')
  try {
    // 列表接口只给每条挂系列摘要（不带成员），要按媒体库卡片的样子展示就得把整个系列的完整条目取回来。
    // sort=series：服务端按系列里的优先级排好（第一个就是卡片「快速进入」的主条目）。
    const data = await api(`/api/library/items?seriesKey=${encodeURIComponent(series.key)}&sort=series&limit=1000`)
    const list = data.items || []
    els.seriesModalList.innerHTML = ''
    for (const member of list) {
      const card = createLibraryCard(member, { seriesBadges: false })
      // 卡片自带的点击是「选中」，弹框里点完还得把框关掉
      card.addEventListener('click', closeSeriesModal)
      // 这两个按钮内部都 stopPropagation 了，事件到不了上面那个 card 监听，得各自补一次
      card.querySelector('.library-continue')?.addEventListener('click', closeSeriesModal)
      card.querySelector('.library-units-go')?.addEventListener('click', closeSeriesModal)
      els.seriesModalList.append(card)
    }
    if (!list.length) els.seriesModalList.innerHTML = '<p class="muted">没有取到同系列条目</p>'
  } catch (error) {
    els.seriesModalList.innerHTML = `<p class="muted">加载失败：${escapeHtml(error.message)}</p>`
  }
}

function closeSeriesModal() {
  els.seriesModal?.classList.add('hidden')
}

// 点卡片是直接进浏览还是进目录：由配置 libraryDirectOpenRules 决定（规则见 server.mjs 的默认值说明）。
// 条目的导入方案（sourceProfile，导入时写死的结构化字段）、类型和单元数都是结构事实，用 tag 驱动导航行为的话手滑删一个 tag 就会静默改掉交互，所以不用 tag。
// 单元数必须 ≥ 1（没有单元没东西可浏览）且 < 规则的 unitsBelow：合并把多集并进一个条目后单元数变多，自然就不再直接跳了。
// 点卡片要操作哪一项：有系列就是系列里优先级最高的那个，否则就是自己。
// 「系列选哪一项」和「进目录还是直接播」是两件事——后者仍由 libraryCardOpensViewer
// 按目标项自己的 sourceProfile/unitCount 决定，这里只负责选目标。
function libraryCardTarget(item) {
  const series = item?.series
  if (!series || series.count < 2 || !series.primaryItemId) return item
  if (series.primaryItemId === item.itemId) return item
  // series.primary 是列表接口附带的主条目摘要（type / itemId / sourceProfile / unitCount）；拿不到就退回自己，别把点击变成空操作
  return series.primary || item
}
function libraryCardOpensViewer(item) {
  const units = Number(item?.unitCount) || 0
  if (units < 1) return false
  const profile = libraryProfileOf(item)
  const kind = libraryEntryKind(item)
  return (Array.isArray(appConfig?.libraryDirectOpenRules) ? appConfig.libraryDirectOpenRules : []).some((rule) => rule
    && units < Number(rule.unitsBelow) && (!rule.profile || rule.profile === profile) && (!rule.kind || rule.kind === kind))
}

// 媒体库卡片的唯一构造处。系列弹框复用它，这样两边的外观和交互不会各走各的。
// seriesBadges=false 用于弹框：框里本来就是同一个系列，再挂红点和「进入」没有意义。
function createLibraryCard(item, { seriesBadges = true, deferThumb = false } = {}) {
  const summary = libraryItemSummary(item)
  const history = libraryHistoryByKey.get(libraryKey(item.type, item.itemId))
  const selected = currentLibraryItem?.type === item.type && currentLibraryItem?.itemId === item.itemId
  const displayTitle = libraryDisplayTitle(item)
  const fullTitle = libraryFullTitle(item)
  const target = libraryCardTarget(item)
  const targetIsSelf = target.itemId === item.itemId
  const viewerFirst = libraryCardOpensViewer(item)
  // 「目录」是回到本项自己的入口。点卡片会跳到系列目标时必须给，否则自己的目录就没法进了；
  // 目标就是自己且不是 viewerFirst 时，它和点卡片完全同义，没必要多一个按钮。
  const showUnitsGo = viewerFirst || !targetIsSelf
  const card = document.createElement('article')
  card.className = `card library-card${selected ? ' selected' : ''}`
  card.dataset.kind = libraryEntryKind(item)   // 点卡片里的标签用新标签页时，按这个类型/导入方案查配置
  card.dataset.profile = libraryProfileOf(item)
  card.title = fullTitle
  card.innerHTML = `
      <div class="library-card-cover">
        ${renderCover(item.cover, displayTitle, { deferred: deferThumb })}
        <div class="library-card-badges">
          <span class="library-type-pill">${escapeHtml(summary.typeLabel)}</span>
          ${renderMergeBadge(item)}
          ${seriesBadges ? renderSeriesBadges(item) : ''}
        </div>
      </div>
      <div class="card-body">
        <div class="card-title" title="${escapeHtml(fullTitle)}">${escapeHtml(displayTitle)}</div>
        <div class="library-card-primary">
          <span class="library-card-meta" title="${escapeHtml(summary.primary)}">${escapeHtml(summary.primary)}</span>
          ${renderMediaInfoLine(item.tags || [])}
        </div>
        <div class="library-card-meta" title="${escapeHtml(summary.secondary)}">${escapeHtml(summary.secondary)}</div>
        ${history ? `<div class="library-card-history">继续：${escapeHtml(history.lastUnitTitle || history.lastUnitId || item.title)}${historyProgressText(history) ? ` · ${escapeHtml(historyProgressText(history))}` : ''}</div>` : ''}
        ${renderTagList(item.tags || [])}
        <div class="library-card-actions">
          <button class="library-continue secondary" type="button">${history ? '继续' : '打开'}</button>
          ${showUnitsGo ? `<button class="library-units-go" type="button" title="${escapeHtml(targetIsSelf ? '点卡片直接播放；这里进目录' : '点卡片进入系列中优先级最高的一项；这里进本项目录')}">目录</button>` : ''}
        </div>
      </div>
    `
  card.addEventListener('click', (event) => {
    // continueLibraryItem 只用到 {type,itemId}，精简的 member 就够，不必取完整条目
    if (libraryCardOpensViewer(target)) continueLibraryItem(target, event).catch((error) => alert(error.message))
    else selectLibraryItem(target.type, target.itemId)
  })
  card.querySelector('.library-units-go')?.addEventListener('click', (event) => {
    event.stopPropagation()
    selectLibraryItem(item.type, item.itemId)
  })
  card.querySelector('.library-series-dot')?.addEventListener('click', (event) => {
    event.stopPropagation()
    openSeriesModal(item)
  })
  card.querySelector('.library-merge-dot')?.addEventListener('click', (event) => {
    event.stopPropagation()
    jumpToMergeGroup(item.mergeGroup?.key || '').catch((error) => alert(error.message))
  })
  card.querySelector('.library-continue')?.addEventListener('click', (event) => {
    event.stopPropagation()
    continueLibraryItem(item, event).catch((error) => alert(error.message))
  })
  attachCardPreviewHover(card, item)
  return card
}

// 卡片封面悬停：停留 300ms 后在卡片旁弹出一个浮层，显示不裁剪的整图（contain）。
// 内容：索引摘要 hasPreview 为真 → 预览动图（地址是封面地址末尾 /cover 换成 /preview）；否则就是封面本身（已缓存，不多发请求）。
// hasPreview 是从元数据结构推出来的，没有预览的条目（如只有迁移带来的 LANraragi 封面）根本不会请求 /preview。
// 预览 404（文件被删）→ 回退封面并记住，不再重复请求。浮层全局只有一个，pointer-events:none，不挡鼠标。
const cardPreviewMissing = new Set()
let hoverPopover = null
let hoverTimer = 0
let hoverToken = 0

function hideHoverPopover() {
  clearTimeout(hoverTimer)
  hoverToken += 1
  if (hoverPopover) hoverPopover.hidden = true
}

function ensureHoverPopover() {
  if (!hoverPopover) {
    hoverPopover = document.createElement('div')
    hoverPopover.className = 'cover-hover-popover'
    hoverPopover.hidden = true
    hoverPopover.setAttribute('aria-hidden', 'true')
    document.body.append(hoverPopover)
    window.addEventListener('scroll', hideHoverPopover, true)
    window.addEventListener('resize', hideHoverPopover)
    window.addEventListener('blur', hideHoverPopover)
    document.addEventListener('click', hideHoverPopover, true)
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hideHoverPopover()
    })
  }
  return hoverPopover
}

function loadHoverImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('load failed'))
    img.src = src
  })
}

async function showHoverPopover(box, item, token) {
  const cover = String(item.cover || '')
  const preview = item.hasPreview && /\/thumbnail\/[^/]+\/cover$/.test(cover) ? cover.replace(/\/cover$/, '/preview') : ''
  let img = null
  if (preview && !cardPreviewMissing.has(preview)) {
    img = await loadHoverImage(preview).catch(() => {
      cardPreviewMissing.add(preview)
      return null
    })
  }
  if (!img) img = await loadHoverImage(cover).catch(() => null)
  if (!img || token !== hoverToken) return
  const start = box.getBoundingClientRect()
  const size = fitPreview({
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    maxWidth: start.width * loadHoverRatio()
  })
  if (!size || !worthExpanding(size, start)) return
  const end = { ...size, ...placeExpanded({ coverRect: start, ...size, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight }) }
  const pop = ensureHoverPopover()
  img.className = 'cover-hover-image'
  img.alt = ''
  pop.replaceChildren(img)
  const px = (r) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
  Object.assign(pop.style, px(end))
  pop.hidden = false
  pop.getAnimations().forEach((animation) => animation.cancel())
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  // 从封面框原位出发：先「提」一下（略放大 + 投影），再长到整图大小。
  // 起点是封面框本身，图用 object-fit: cover，所以第一帧和卡片上看到的一样；
  // 框的比例逐渐过渡到整图比例，被裁掉的部分随展开慢慢露出来。
  const shadowOff = '0 0 0 1px rgba(0,0,0,0), 0 0 0 rgba(0,0,0,0)'
  const shadowOn = '0 0 0 1px var(--site-border), 0 10px 30px rgba(0,0,0,0.45)'
  pop.animate(
    [
      { ...px(start), transform: 'scale(1)', boxShadow: shadowOff, offset: 0 },
      { ...px(start), transform: 'scale(1.05)', boxShadow: shadowOn, offset: 0.3, easing: 'cubic-bezier(.2,.8,.2,1)' },
      { ...px(end), transform: 'scale(1)', boxShadow: shadowOn, offset: 1 }
    ],
    { duration: 300, easing: 'ease-out' }
  )
}

function attachCardPreviewHover(card, item) {
  const box = card.querySelector('.library-card-cover')
  // 没封面（占位）没得放大
  if (!box || !item?.cover || !box.querySelector('img.cover:not(.placeholder)')) return
  box.addEventListener('mouseenter', () => {
    hideHoverPopover()
    const token = hoverToken
    hoverTimer = setTimeout(() => showHoverPopover(box, item, token), HOVER_DELAY_MS)
  })
  box.addEventListener('mouseleave', hideHoverPopover)
}

// 导入方案筛选的选项直接取自 mediaImportProfiles，和导入页同一份定义，
// 新增方案时不用两边各改一次。
function syncLibrarySourceProfileOptions() {
  const select = els.librarySourceProfile
  if (!select) return
  const current = select.value
  select.innerHTML = '<option value="">导入方案：全部</option>'
  for (const [value, info] of Object.entries(mediaImportProfiles)) {
    // 迁移方案只是个「怎么导入」的动作，迁移来的条目和新导入的用同一个方案值，下拉里不单列
    if (value === 'custom' || info.migration) continue
    const option = document.createElement('option')
    option.value = value
    option.textContent = `方案：${info.label}`
    select.append(option)
  }
  select.value = [...select.options].some((o) => o.value === current) ? current : ''
}

// —— 媒体库搜索条件预设 ——
// 常用筛选条件存成一条条命名预设，方便来回切换，不用每次手动把 tag 搜索框 +
// 类型/导入方案/系列字幕/排序/每页 这几项重新摆一遍。跟这个应用里其它个人
// 偏好（播放速度、字幕缩放……）一样走 localStorage，不进服务端 config——
// 换浏览器会丢，但实现成本低很多，这类个人速查条件本来也不需要跨设备同步。
const LIBRARY_SEARCH_PRESETS_KEY = 'copymanga.librarySearchPresets'
const LIBRARY_SEARCH_PRESETS_MAX = 50

function loadLibrarySearchPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(LIBRARY_SEARCH_PRESETS_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function saveLibrarySearchPresets(list) {
  localStorage.setItem(LIBRARY_SEARCH_PRESETS_KEY, JSON.stringify(list))
}

function renderLibrarySearchPresetOptions() {
  const select = els.librarySearchPresetSelect
  if (!select) return
  const current = select.value
  select.innerHTML = '<option value="">选择预设…</option>'
  for (const preset of loadLibrarySearchPresets()) {
    const option = document.createElement('option')
    option.value = preset.name
    option.textContent = preset.name
    select.append(option)
  }
  select.value = [...select.options].some((o) => o.value === current) ? current : ''
}

// 读「现在界面上」这 6 项的值，保存时用。
function currentLibrarySearchPresetFields() {
  return {
    tagSearch: els.libraryTagSearch?.value || '',
    type: els.libraryType?.value || 'all',
    sourceProfile: els.librarySourceProfile?.value || '',
    seriesSubtitle: els.librarySeriesSubtitle?.value || 'any',
    sort: els.librarySort?.value || 'imported_desc',
    limit: els.libraryLimit?.value || '20',
  }
}

// 把预设的 6 项值填回界面控件——只填值，不管 select 里有没有这个 option
// （比如导入方案预设保存之后又被删了），填不进去的保持控件原来的值，不报错。
function applyLibrarySearchPresetFields(fields) {
  if (els.libraryTagSearch) els.libraryTagSearch.value = fields.tagSearch || ''
  const trySet = (select, value) => {
    if (!select || value === undefined) return
    if ([...select.options].some((o) => o.value === value)) select.value = value
  }
  trySet(els.libraryType, fields.type)
  trySet(els.librarySourceProfile, fields.sourceProfile)
  trySet(els.librarySeriesSubtitle, fields.seriesSubtitle)
  trySet(els.librarySort, fields.sort)
  trySet(els.libraryLimit, fields.limit)
}

// —— 合并 ——
// 候选来自索引缓存里的 workGroups（workKey 相同且 >=2）。进页面只读内存里的那份，
// 不重建；脚本写完 workKey 之后得点「重建索引并刷新」，否则看到的还是旧分组。
let mergePage = 1
let mergeTotalPages = 1
let mergeKeyword = ''
// 每页条数原来是写死的常量，现在跟媒体库页一样给个下拉框选，20 是没选过时的默认值。
const mergeLimit = () => Math.max(1, Number(els.mergeLimit?.value || 20))
// 合并完不自动刷新（人工逐组确认的流程，列表在脚下变掉最烦），所以得自己记住
// 哪些组点过了，否则那张卡看上去和没合过一模一样。刷新即清空——它只是视觉标记，
// 不是事实来源，真相始终在重建后的索引里。
const mergedGroupKeys = new Map()
// 展开过哪几组 + 滚到哪儿。从成员卡片点进视频会切到媒体库，切回来时这一页是整个
// 重建的，不记这两样就永远落回「全部折叠的第一页」，刚看到哪组全白费。
// 按 workKey 记而不是按下标：翻页、搜索、合并之后下标早就不是同一组了。
const expandedGroupKeys = new Set()
let mergeScrollTop = 0

function rememberMergeScroll() {
  if (els.mergeGroups) mergeScrollTop = els.mergeGroups.scrollTop || 0
}

function restoreMergeScroll() {
  if (els.mergeGroups && mergeScrollTop) els.mergeGroups.scrollTop = mergeScrollTop
}

// 翻页、搜索、重建索引是「主动换了一批内容」，还原旧位置就成了跳到不相干的地方。
// 只有「切走再切回来」才该还原，所以这些入口要显式清掉。
function resetMergePosition() {
  expandedGroupKeys.clear()
  mergeScrollTop = 0
}

function mergeCandidatesQuery(page = mergePage) {
  const params = new URLSearchParams({ page: String(page), limit: String(mergeLimit()) })
  if (mergeKeyword) params.set('q', mergeKeyword)
  return `/api/library/merge-candidates?${params}`
}

// 从媒体库角标跳过来：只知道 workKey，不知道在第几页，交给服务端用 focus 算。
// 落地后自动展开那一组——跳过来就是为了看它，还要再点一下没道理。
async function jumpToMergeGroup(workKey) {
  if (!workKey) return
  showView('merge-view')
  resetMergePosition()
  mergeKeyword = ''
  if (els.mergeKeyword) els.mergeKeyword.value = ''
  const params = new URLSearchParams({ limit: String(mergeLimit()), focus: workKey })
  const data = await api(`/api/library/merge-candidates?${params}`)
  if (!data.focusFound) {
    // 索引没重建时媒体库和合并页会短暂不一致，这时候得说清楚，不能静默落到第 1 页
    alert(`合并页里找不到这一组（${workKey}）。可能索引还没重建，点「重建索引并刷新」再试。`)
  }
  mergePage = data.page || 1
  expandedGroupKeys.add(workKey)
  await loadMergeCandidates()
  refreshAnidbDumpStatus().catch(() => {})
  // 滚到那一组。展开是异步拉卡片的，等一帧让高度先撑开，否则滚不到位。
  requestAnimationFrame(() => {
    const card = [...document.querySelectorAll('.merge-group')]
      .find((node) => node.querySelector('.merge-group-key')?.textContent === workKey)
    card?.scrollIntoView({ block: 'start' })
  })
}

async function loadMergeCandidates() {
  if (!els.mergeGroups) return
  els.mergeGroups.textContent = '读取中...'
  try {
    const data = await api(mergeCandidatesQuery())
    const groups = data.items || []
    mergeTotalPages = Math.max(1, Math.ceil((data.total || 0) / mergeLimit()))
    if (els.mergePage && document.activeElement !== els.mergePage) {
      els.mergePage.value = String(mergePage)
    }
    if (els.mergePage) els.mergePage.max = String(mergeTotalPages)
    if (els.mergePageTotal) els.mergePageTotal.textContent = `/ ${mergeTotalPages} 页`
    if (els.mergePageInfo) {
      els.mergePageInfo.textContent = `共 ${data.total || 0} 组`
        + (mergeKeyword ? `（搜索 "${mergeKeyword}"）` : '')
        + (data.indexStatus !== 'ready' ? `（索引 ${data.indexStatus}）` : '')
    }
    renderMergeIndexHint(data)
    if (els.mergePrev) els.mergePrev.disabled = mergePage <= 1
    if (els.mergeNext) els.mergeNext.disabled = mergePage >= mergeTotalPages
    if (els.mergeRunPage) els.mergeRunPage.disabled = !groups.length
    renderMergeGroups(groups)
  } catch (error) {
    els.mergeGroups.textContent = `读取失败：${error.message}`
  }
}

// 索引被标脏之后 status 仍然是 'ready'，不单独提示的话，页面看起来一切正常，
// 实际显示的是重建之前的分组——「改完没生效」的困惑基本都出在这儿。
function renderMergeIndexHint(data) {
  if (!els.mergeIndexHint) return
  const stale = Boolean(data?.indexDirty)
  els.mergeIndexHint.hidden = !stale
  if (stale) {
    els.mergeIndexHint.textContent = '索引已过期：条目有变动但还没重建，下面是旧分组。'
      + '点右上角「重建索引并刷新」。'
  }
}

// 重建索引再读候选。进页面走的是纯内存读（约 0.6ms），重建是全盘扫描（31 条约 390ms），
// 所以只在手动点这个按钮时才付这份代价。
async function refreshMergeCandidates() {
  const button = els.mergeRefresh
  const original = button?.textContent
  if (button) { button.disabled = true; button.textContent = '重建中...' }
  try {
    let status = await api('/api/library/index/rebuild', { method: 'POST', body: '{}' })
    const startedAt = Date.now()
    while (status.status === 'building' && Date.now() - startedAt < 120000) {
      await sleep(1500)
      status = await api('/api/library/index/status')
    }
    libraryIndexStatus = status
    renderLibraryIndexStatus()
    mergedGroupKeys.clear()
    resetMergePosition()
    mergePage = 1
    await loadMergeCandidates()
  } finally {
    if (button) { button.disabled = false; button.textContent = original }
  }
}

function renderMergeGroups(groups) {
  els.mergeGroups.innerHTML = ''
  if (!groups.length) {
    els.mergeGroups.innerHTML = mergeKeyword
      ? `<p class="muted">没有标题含「${escapeHtml(mergeKeyword)}」的分组。</p>`
      : '<p class="muted">没有可合并的分组。候选来自索引缓存，'
        + '元数据脚本写完 workKey 之后需要先点「重建索引并刷新」。</p>'
    return
  }
  for (const group of groups) {
    els.mergeGroups.append(createMergeGroupCard(group))
  }
  // 卡片是展开时异步拉的，不等一帧的话此刻列表高度还没撑开，scrollTop 会被钳成 0
  requestAnimationFrame(restoreMergeScroll)
}

function createMergeGroupCard(group) {
  const card = document.createElement('article')
  card.className = 'card merge-group'
  const done = mergedGroupKeys.get(group.key)
  // 折叠行显示主条目标题而不是光秃秃的 workKey：anidb:16913 这种 key 根本认不出
  // 是哪部作品，只剩它的话每组都得点开才知道是什么，等于没有折叠态。
  const primary = group.members[0] || {}
  card.innerHTML = `
      <div class="merge-group-head">
        <button class="merge-group-toggle" type="button" aria-expanded="false">
          <span class="merge-group-caret" aria-hidden="true"></span>
          <span>
            <span class="merge-group-name" title="${escapeHtml(primary.title || '')}">${escapeHtml(primary.title || group.key)}</span>
            <span class="muted"><span class="merge-group-key">${escapeHtml(group.key)}</span> · ${group.count} 个条目 · 合并后 ${group.unitTotal} 单元</span>
          </span>
        </button>
        <span class="merge-group-done" ${done ? '' : 'hidden'}>${escapeHtml(done || '')}</span>
        <button class="merge-group-run" type="button" ${done ? 'disabled' : ''}>${done ? '已合并' : '合并这组'}</button>
      </div>
      <div class="merge-group-cards" hidden></div>`

  const toggle = card.querySelector('.merge-group-toggle')
  const cards = card.querySelector('.merge-group-cards')
  let loaded = false
  async function setOpen(open) {
    cards.hidden = !open
    // 三角的朝向由 CSS 按 aria-expanded 画，这里只负责把状态说清楚
    toggle.setAttribute('aria-expanded', String(open))
    // 记住展开的是哪一组：从卡片点进视频会切到媒体库，切回来时整页重建，
    // 不记就永远落回「全部折叠的第一页」。
    if (open) expandedGroupKeys.add(group.key)
    else expandedGroupKeys.delete(group.key)
    // 候选里的成员记录没有 tags（只有 type/itemId/title/cover/unitCount 这些），
    // 渲染卡片要完整 item，所以展开时才拉——不展开就一个请求都不发。
    if (!open || loaded) return
    loaded = true
    cards.textContent = '读取中...'
    try {
      cards.innerHTML = ''
      cards.append(...await loadMergeMemberCards(group))
    } catch (error) {
      loaded = false
      cards.textContent = `读取失败：${error.message}`
    }
  }
  toggle.addEventListener('click', () => { setOpen(cards.hidden).catch(() => {}) })
  if (expandedGroupKeys.has(group.key)) setOpen(true).catch(() => {})

  card.querySelector('.merge-group-run').addEventListener('click', async (event) => {
    const button = event.currentTarget
    button.disabled = true
    button.textContent = '合并中...'
    try {
      const result = await runMergeGroup(group)
      markMergeGroupDone(card, group, result)
    } catch (error) {
      alert(`合并失败：${error.message}`)
      button.disabled = false
      button.textContent = '合并这组'
    }
  })
  return card
}

// 合并成功只就地标一下，不自动刷新也不移除卡片——逐组人工确认的流程里，
// 列表在脚下重排比留着一张旧卡更难受。真实状态要等你自己点刷新。
function markMergeGroupDone(card, group, result) {
  const moved = (result?.merged || []).length
  const label = `已合并 ${moved} 项，刷新后消失`
  mergedGroupKeys.set(group.key, label)
  const done = card.querySelector('.merge-group-done')
  done.hidden = false
  done.textContent = label
  const button = card.querySelector('.merge-group-run')
  button.disabled = true
  button.textContent = '已合并'
  card.classList.add('merged')
}

async function loadMergeMemberCards(group) {
  const items = await Promise.all(group.members.map(async (member) => {
    const type = member.type || group.members[0]?.type || 'media'
    const item = await api(`/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(member.itemId)}`)
    return { ...item, type: item.type || type }
  }))
  return items.map((item, index) => {
    // 系列红点在这儿没意义：一个分组本来就是同一部作品，再挂一次只会干扰判断。
    const node = createLibraryCard(item, { seriesBadges: false })
    node.classList.add('merge-member-card')
    if (index === 0) node.classList.add('merge-member-primary')
    // createLibraryCard 的点击目标是媒体库视图的面板，停在合并页点下去会写进
    // 一个看不见的 DOM。捕获阶段先把视图切过去，再让它原来的处理器跑。
    // 顺便记下滚动位置——这一跳正是「回来时找不到刚才那组」的起点。
    node.addEventListener('click', () => {
      rememberMergeScroll()
      showView('library-view')
    }, { capture: true })
    return node
  })
}

async function runMergeGroup(group) {
  const sourceItemIds = group.members.slice(1).map((m) => m.itemId)
  if (!sourceItemIds.length) return null
  const type = group.members[0].type || 'media'
  const result = await api('/api/library/merge', {
    method: 'POST',
    body: JSON.stringify({ type, targetItemId: group.targetItemId, sourceItemIds }),
  })
  // 合并本身不保留源条目的 tag（见合并页面自己的提示文案），这里给个补救：
  // 勾了脚本就对合并后的条目重跑一遍，跟库存那边"执行全量"是同一个接口。
  // 不 await——这个接口是扔进后台队列就返回，不是跑完脚本才返回；"合并当前页
  // 全部"是逐组 await runMergeGroup 的循环，这里要是 await 到脚本跑完，等于
  // 把本该并行的脚本执行硬串成了合并一组等一组，没必要也没理由这么慢。
  const actionIds = checkedTagScriptIds('merge-tag-script')
  if (actionIds.length && result?.item?.itemId) {
    api(`/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(result.item.itemId)}/metadata-actions`, {
      method: 'POST',
      body: JSON.stringify({ actionIds, force: true }),
    }).catch(() => {})
  }
  return result
}

// VNDB dump：刷新是后台任务，跑着的时候每 2 秒轮询一次进度
let vndbDumpPollTimer = null
function vndbDumpStatusText(d) {
  const job = d.job
  if (job?.status === 'running') {
    const progress = job.total ? `${(job.bytes / 1048576).toFixed(0)} / ${(job.total / 1048576).toFixed(0)} MB` : job.bytes ? `${(job.bytes / 1048576).toFixed(0)} MB` : ''
    return `VNDB dump：${job.message}${progress ? ` · ${progress}` : ''}`
  }
  const from = d.mode === 'release' ? '刷新从 GitHub 下预构建索引' : '刷新从 VNDB 官方下整库 dump'
  const head = d.exists
    ? `VNDB dump：${d.vns || '?'} 部作品 · ${d.titles || '?'} 个标题 · ${(d.size / 1048576).toFixed(1)} MB · ${d.source || ''}${d.origin === 'release' ? '（预构建索引）' : ''} · 生成于 ${String(d.builtAt || d.mtime).slice(0, 19).replace('T', ' ')} · ${from}`
    : `VNDB dump 还没下载（目录 ${d.dir}；${from}）`
  if (job?.status === 'failed') return `${head} · 上次刷新失败：${job.message}`
  if (job?.status === 'done') return `${head} · ${job.message}`
  return head
}

async function refreshVndbDumpStatus() {
  if (!els.mergeVndbStatus) return
  clearTimeout(vndbDumpPollTimer)
  try {
    const d = await api('/api/vndb/dump')
    els.mergeVndbStatus.textContent = vndbDumpStatusText(d)
    const running = d.job?.status === 'running'
    if (els.mergeVndbRefresh) els.mergeVndbRefresh.disabled = running
    if (running) vndbDumpPollTimer = setTimeout(() => refreshVndbDumpStatus().catch(() => {}), 2000)
  } catch (error) {
    els.mergeVndbStatus.textContent = `VNDB dump 状态读取失败：${error.message}`
  }
}

async function refreshAnidbDumpStatus() {
  refreshVndbDumpStatus().catch(() => {})
  if (!els.mergeDumpStatus) return
  try {
    const d = await api('/api/anidb/dump')
    els.mergeDumpStatus.textContent = d.exists
      ? `AniDB dump：${d.animeCount || '?'} 部 · ${(d.size / 1048576).toFixed(1)} MB · 更新于 ${String(d.mtime).slice(0, 19).replace('T', ' ')}`
      : `AniDB dump 还没下载（目录 ${d.dir}）`
  } catch (error) {
    els.mergeDumpStatus.textContent = `AniDB dump 状态读取失败：${error.message}`
  }
}

const libraryThumbLoader = createThumbLoader({ getSettings: () => thumbSettingsFromConfig(appConfig || {}) })

function renderLibraryItems() {
  els.libraryItems.innerHTML = ''
  libraryPage = Math.max(1, Math.min(libraryTotalPages, libraryPage))
  if (els.libraryPage && document.activeElement !== els.libraryPage) {
    els.libraryPage.value = String(libraryPage)
  }
  if (els.libraryPage) els.libraryPage.max = String(libraryTotalPages)
  if (els.libraryPageTotal) els.libraryPageTotal.textContent = `/ ${libraryTotalPages} 页 · ${libraryTotalItems} 个`
  if (els.libraryFirst) els.libraryFirst.disabled = libraryPage <= 1
  if (els.libraryPrev) els.libraryPrev.disabled = libraryPage <= 1
  if (els.libraryNext) els.libraryNext.disabled = libraryPage >= libraryTotalPages
  renderLibraryIndexStatus()
  // 点标签开出来的搜索页（tab=new）卡片多（每页 100 / 500）时分批建 DOM：先建一批，滚到底部附近再建下一批；页内匹配跳转到还没建的卡片时按需建到那里。
  // 普通库页仍然一次建完（浏览器自带的查找 / 全选依赖完整 DOM）
  resetLibraryChunks()
  renderLibraryChunk(libraryTabIsNew && libraryItems.length > LIBRARY_LAZY_THRESHOLD ? LIBRARY_CHUNK : libraryItems.length)
  refreshLibraryFind({ jump: libraryFindBootJump })
  libraryFindBootJump = false
  if (libraryItems.length === 0) {
    els.libraryItems.innerHTML = libraryIndexStatus && libraryIndexStatus.status !== 'ready'
      ? '<p class="muted">媒体缓存未就绪，请点击重建缓存</p>'
      : '<p class="muted">暂无媒体库条目</p>'
  }
  updateLibraryMetadataActionButtons()
}

// ===== 库页：分批渲染 / 页内匹配 / 卡片宽度 / 页面宽度 / 封面放大 =====
const LIBRARY_LAZY_THRESHOLD = 60   // tab=new 的搜索页一页超过这么多张才分批
const LIBRARY_CHUNK = 40
let libraryRendered = 0
let libraryChunkObserver = null
let librarySentinel = null

function resetLibraryChunks() {
  libraryChunkObserver?.disconnect()
  libraryChunkObserver = null
  librarySentinel = null
  libraryRendered = 0
}

// 第一批：attach（重置并从头来）；后面几批：append（接在队列后面，不中止在飞的请求）
function attachLibraryThumbs(first) {
  const images = els.libraryItems.querySelectorAll('img.cover[data-src]')
  if (first) libraryThumbLoader.attach(images, { root: els.libraryItems })   // 卡片列表自己是带滚动条的容器
  else libraryThumbLoader.append(images)
}

function renderLibraryChunk(upTo) {
  const end = Math.min(libraryItems.length, Math.max(libraryRendered, upTo))
  if (end > libraryRendered) {
    const frag = document.createDocumentFragment()
    for (let i = libraryRendered; i < end; i++) frag.append(createLibraryCard(libraryItems[i], { deferThumb: true }))
    const first = libraryRendered === 0
    libraryRendered = end
    if (librarySentinel?.isConnected) els.libraryItems.insertBefore(frag, librarySentinel)
    else els.libraryItems.append(frag)
    attachLibraryThumbs(first)
  }
  if (libraryRendered >= libraryItems.length) {
    libraryChunkObserver?.disconnect()
    libraryChunkObserver = null
    librarySentinel?.remove()
    librarySentinel = null
  } else if (!librarySentinel) {
    librarySentinel = document.createElement('div')
    librarySentinel.className = 'library-lazy-sentinel'
    els.libraryItems.append(librarySentinel)
    if (typeof IntersectionObserver === 'function') {
      libraryChunkObserver = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) renderLibraryChunk(libraryRendered + LIBRARY_CHUNK)
      }, { root: els.libraryItems, rootMargin: '800px 0px' })
      libraryChunkObserver.observe(librarySentinel)
    } else {
      renderLibraryChunk(libraryItems.length)   // 没有 IntersectionObserver：不分批，一次建完
    }
  }
  // 哨兵还在（后面还有）：重新观察一次，让「建完这批哨兵仍在视口附近」的情况马上接着建下一批，不用等再滚一下
  if (librarySentinel && libraryChunkObserver) { libraryChunkObserver.unobserve(librarySentinel); libraryChunkObserver.observe(librarySentinel) }
  applyLibraryFindClasses()
}

// —— 页内匹配：只管当前页的卡片。按数据（标题 / 标签 / 摘要）匹配，不看 DOM，所以没建出来的卡片也能命中 ——
let libraryFindHits = []
let libraryFindIndex = -1
let libraryFindBootJump = false   // 路由带了 find：第一次渲染结果时跳到第一个命中，之后换页 / 刷新照旧不跳

function libraryFindText(item) {
  const summary = libraryItemSummary(item)
  return [libraryFullTitle(item), libraryDisplayTitle(item), ...(item.tags || []), summary.primary, summary.secondary].join('\n').toLowerCase()
}

function applyLibraryFindClasses() {
  const cards = els.libraryItems.querySelectorAll(':scope > .library-card')
  const hits = new Set(libraryFindHits)
  cards.forEach((card, index) => {
    card.classList.toggle('library-find-hit', hits.has(index))
    card.classList.toggle('library-find-current', libraryFindIndex >= 0 && libraryFindHits[libraryFindIndex] === index)
  })
}

function updateLibraryFindUi() {
  const query = els.libraryFind?.value.trim() || ''
  if (els.libraryFindCount) els.libraryFindCount.textContent = !query ? '' : libraryFindHits.length ? `${libraryFindIndex + 1}/${libraryFindHits.length}` : '无'
  const none = !libraryFindHits.length
  if (els.libraryFindPrev) els.libraryFindPrev.disabled = none
  if (els.libraryFindNext) els.libraryFindNext.disabled = none
  els.libraryFind?.classList.toggle('library-find-empty', Boolean(query) && none)
}

function scrollLibraryFindIntoView() {
  const index = libraryFindHits[libraryFindIndex]
  if (index === undefined) return
  renderLibraryChunk(index + 1)   // 还没建出来的先建到这里
  els.libraryItems.querySelectorAll(':scope > .library-card')[index]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

// 重新算匹配（输入变了 / 换页了）；jump：是否跳到第一个命中（换页时不跳）
function refreshLibraryFind({ jump = true } = {}) {
  const terms = (els.libraryFind?.value || '').toLowerCase().split(/\s+/).filter(Boolean)
  libraryFindHits = []
  libraryFindIndex = -1
  if (terms.length) {
    libraryItems.forEach((item, index) => {
      const text = libraryFindText(item)
      if (terms.every((term) => text.includes(term))) libraryFindHits.push(index)
    })
    if (libraryFindHits.length && jump) libraryFindIndex = 0
  }
  applyLibraryFindClasses()
  updateLibraryFindUi()
  if (jump) scrollLibraryFindIntoView()
}

function stepLibraryFind(direction) {
  if (!libraryFindHits.length) return
  libraryFindIndex = libraryFindIndex < 0
    ? (direction > 0 ? 0 : libraryFindHits.length - 1)
    : (libraryFindIndex + direction + libraryFindHits.length) % libraryFindHits.length
  applyLibraryFindClasses()
  updateLibraryFindUi()
  scrollLibraryFindIntoView()
}

els.libraryFind?.addEventListener('input', () => refreshLibraryFind())
els.libraryFind?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); stepLibraryFind(event.shiftKey ? -1 : 1) }
  else if (event.key === 'Escape') { els.libraryFind.value = ''; refreshLibraryFind({ jump: false }); els.libraryFind.blur() }
})
els.libraryFindPrev?.addEventListener('click', () => stepLibraryFind(-1))
els.libraryFindNext?.addEventListener('click', () => stepLibraryFind(1))
// Ctrl / ⌘ + F：在库页里聚焦页内匹配框（浏览器自带的查找看不到还没建出来的卡片）
document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return
  if (!document.querySelector('#library-view')?.classList.contains('active') || !els.libraryFind) return
  event.preventDefault()
  els.libraryFind.focus()
  els.libraryFind.select()
})

// —— 库页的悬浮 ▲▼ 分段滚动：滚的是卡片网格 #library-items（桌面布局里它自己 overflow:auto）；窄屏（≤900px）整页滚动时改滚页面 ——
const libraryScrollTarget = () => {
  const grid = els.libraryItems
  if (!grid) return null
  if (grid.scrollHeight > grid.clientHeight + 1 || !document.scrollingElement || document.scrollingElement.scrollHeight <= window.innerHeight + 1) return grid
  return document.scrollingElement
}
// 「自动」按钮（▲▼ 之间）：等价于按「更多 → 自动滚动频率」连续点 ▼；频率存本机（localStorage），'max' = 持续滚动（等价于一直按着）
const SCROLL_AUTO_RATE_KEY = 'copymanga.scrollAutoRate'
const SCROLL_AUTO_RATES = ['0.2', '0.5', '1', '2', '3', '4', '5', '6', '8', '10', 'max']
const scrollAutoRate = () => { const v = localStorage.getItem(SCROLL_AUTO_RATE_KEY) || '1'; return v === 'max' ? 'max' : Number(v) || 1 }
// 频率滑块（离散 11 档，对应 SCROLL_AUTO_RATES）：每次点击时现取，拖动立即生效；媒体库「更多」和图集 / 图片浏览的「更多」共用同一个设置
const scrollAutoText = (v) => (v === 'max' ? '持续（最大）' : `每秒 ${v} 次`)
function bindScrollAutoRate(slider, label) {
  if (!slider) return
  const saved = localStorage.getItem(SCROLL_AUTO_RATE_KEY)
  slider.min = '0'
  slider.max = String(SCROLL_AUTO_RATES.length - 1)
  slider.step = '1'
  const sync = () => { if (label) label.textContent = scrollAutoText(SCROLL_AUTO_RATES[Number(slider.value)]) }
  slider.value = String(Math.max(0, SCROLL_AUTO_RATES.indexOf(SCROLL_AUTO_RATES.includes(saved) ? saved : '1')))
  sync()
  slider.addEventListener('input', () => { try { localStorage.setItem(SCROLL_AUTO_RATE_KEY, SCROLL_AUTO_RATES[Number(slider.value)]) } catch { /* 存不下就只在本次生效 */ } sync() })
}
bindScrollAutoRate(document.querySelector('#library-scroll-auto-rate'), document.querySelector('#library-scroll-auto-rate-val'))
if (els.libraryItems) createScrollButtons({ host: document.querySelector('#library-view'), getTarget: libraryScrollTarget, label: '媒体库分段滚动', getAutoRate: scrollAutoRate })

// —— 卡片宽度 / 页面总宽度 / 封面放大倍率：各存各的（localStorage），拖动的交互复用 openWidthAdjust ——
const LIBRARY_CARD_W_KEY = 'copymanga.libraryCardWidth'
const LIBRARY_PAGE_W_KEY = 'copymanga.libraryPageWidth'
const HOVER_RATIO_KEY = 'copymanga.hoverRatio'
const LIBRARY_CARD_W_MIN = 120
const LIBRARY_CARD_W_MAX = 480
const LIBRARY_PAGE_W_MIN = 640
const loadStoredNumber = (key, min, max) => {
  const n = Number(localStorage.getItem(key))
  return Number.isFinite(n) && n >= min && n <= max ? n : 0   // 0 = 默认
}
function storeNumber(key, value) {
  if (value > 0) localStorage.setItem(key, String(Math.round(value)))
  else localStorage.removeItem(key)
}
function loadHoverRatio() {
  const n = Number(localStorage.getItem(HOVER_RATIO_KEY))
  return Number.isFinite(n) && n >= 1 && n <= 3 ? n : HOVER_MAX_COVER_RATIO
}
function applyLibraryCardWidth() {
  const width = loadStoredNumber(LIBRARY_CARD_W_KEY, LIBRARY_CARD_W_MIN, LIBRARY_CARD_W_MAX)
  els.libraryItems.classList.toggle('library-card-fixed', width > 0)
  if (width) els.libraryItems.style.setProperty('--library-card-w', `${width}px`)
  else els.libraryItems.style.removeProperty('--library-card-w')
}
function applyLibraryPageWidth() {
  const view = document.querySelector('#library-view')
  const width = loadStoredNumber(LIBRARY_PAGE_W_KEY, LIBRARY_PAGE_W_MIN, 100000)
  view.classList.toggle('library-width-custom', width > 0)
  if (width) view.style.setProperty('--library-width', `${width}px`)
  else view.style.removeProperty('--library-width')
}
function closeLibraryMoreMenu() {
  document.querySelector('#library-view .library-more-controls')?.removeAttribute('open')
}
function toggleLibraryCardWidth() {
  if (widthAdjustCleanup) { exitWidthAdjust({ apply: false }); return }
  const first = els.libraryItems.querySelector(':scope > .library-card')
  if (!first) return
  closeLibraryMoreMenu()
  // 单边模式：左线固定在第一张卡片的左边，只拖右线，宽度 = 一张卡片的宽度
  openWidthAdjust({
    host: els.libraryItems,
    vertical: els.libraryItems,
    min: LIBRARY_CARD_W_MIN,
    available: LIBRARY_CARD_W_MAX,
    current: Math.round(first.getBoundingClientRect().width),
    anchorLeft: () => first.getBoundingClientRect().left,
    unit: 'px / 张',
    noFull: true,
    reset: { label: '重置默认' },
    buttons: [els.libraryCardWidth],
    onApply: (value) => {
      storeNumber(LIBRARY_CARD_W_KEY, value === null ? 0 : value)
      applyLibraryCardWidth()
    },
  })
}
function toggleLibraryPageWidth() {
  if (widthAdjustCleanup) { exitWidthAdjust({ apply: false }); return }
  const view = document.querySelector('#library-view')
  closeLibraryMoreMenu()
  const available = Math.floor(view.parentElement?.clientWidth || window.innerWidth)
  const saved = loadStoredNumber(LIBRARY_PAGE_W_KEY, LIBRARY_PAGE_W_MIN, 100000)
  openWidthAdjust({
    host: view,
    vertical: view,
    min: Math.min(LIBRARY_PAGE_W_MIN, available),
    available,
    // 没存过就从比铺满窄一点的位置起步：铺满时两条线正好贴在窗口边上，一半在屏幕外，抓不住
    current: saved || available - 80,
    reset: { label: '重置默认' },
    buttons: [els.libraryPageWidth],
    adjustingEl: view,
    onApply: (value) => {
      // 拖到最大（或离最大不到 24px）= 铺满 = 默认；起步位置没动过也不存（还是默认）
      storeNumber(LIBRARY_PAGE_W_KEY, value === null || value === 'full' || value >= available - 24 || (!saved && value === available - 80) ? 0 : value)
      applyLibraryPageWidth()
    },
  })
}
els.libraryCardWidth?.addEventListener('click', toggleLibraryCardWidth)
els.libraryPageWidth?.addEventListener('click', toggleLibraryPageWidth)
if (els.libraryHoverRatio) {
  els.libraryHoverRatio.value = String(loadHoverRatio())
  els.libraryHoverRatio.addEventListener('change', () => {
    const n = Number(els.libraryHoverRatio.value)
    if (Number.isFinite(n) && n >= 1 && n <= 3) localStorage.setItem(HOVER_RATIO_KEY, String(Math.round(n * 10) / 10))
    else localStorage.removeItem(HOVER_RATIO_KEY)
    els.libraryHoverRatio.value = String(loadHoverRatio())
  })
}
applyLibraryCardWidth()
applyLibraryPageWidth()

function renderLibraryIndexStatus() {
  if (!els.libraryIndexStatus) return
  const status = libraryIndexStatus || {}
  const built = status.builtAt ? formatMinuteDate(status.builtAt) : '无'
  const stateText = ({
    ready: status.dirty ? '缓存需更新' : '缓存正常',
    building: '缓存构建中',
    failed: '缓存失败',
    missing: '缓存缺失',
  })[status.status] || '缓存未知'
  els.libraryIndexStatus.textContent = `${stateText} · 上次成功 ${built} · ${status.itemCount || 0} 个`
  els.libraryIndexStatus.title = status.error || ''
}

async function rebuildLibraryIndex() {
  try {
    setLoading(els.libraryIndexRebuild, true)
    libraryIndexStatus = await api('/api/library/index/rebuild', { method: 'POST', body: '{}' })
    renderLibraryIndexStatus()
    const startedAt = Date.now()
    while (Date.now() - startedAt < 120000) {
      await sleep(1500)
      libraryIndexStatus = await api('/api/library/index/status')
      renderLibraryIndexStatus()
      if (libraryIndexStatus.status !== 'building') break
    }
    libraryPage = 1
    await loadLibraryItems()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.libraryIndexRebuild, false)
  }
}

function jumpLibraryPage() {
  libraryPage = Math.max(1, Math.min(libraryTotalPages, Math.floor(Number(els.libraryPage?.value || 1))))
  loadLibraryItems().catch((error) => alert(error.message))
}

function jumpMergePage() {
  mergePage = Math.max(1, Math.min(mergeTotalPages, Math.floor(Number(els.mergePage?.value || 1))))
  resetMergePosition()
  loadMergeCandidates().catch((error) => alert(error.message))
}

async function selectLibraryItem(type, itemId) {
  openLibraryFloat()
  try {
    els.libraryItemTitle.textContent = itemId
    els.libraryItemMeta.textContent = '读取目录中...'
    els.libraryUnits.className = 'chapters empty-panel'
    els.libraryUnits.textContent = '读取目录中...'
    const [item, units, progress] = await Promise.all([
      api(`/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}`),
      api(`/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}/units`),
      api(`/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}/progress`),
    ])
    currentLibraryItem = item
    currentLibraryUnits = units
    currentLibraryProgress = progress
    syncLibraryItemInList(item)
    els.libraryItemTitle.textContent = item.title
    els.libraryItemMeta.textContent = libraryDetailMeta(item, units)
    els.libraryItemTags.value = (item.tags || []).join(', ')
    els.librarySaveTags.disabled = false
    els.librarySubtitles.disabled = item.type !== 'media'
    els.libraryThumbnails.disabled = item.type !== 'media'
    if (!tagScripts.length) await loadTagScripts().catch(() => {})
    updateLibraryMetadataActionButtons()
    renderLibraryItems()
    renderLibraryUnits()
  } catch (error) {
    els.libraryItemMeta.textContent = `读取失败：${error.message}`
    els.libraryUnits.className = 'chapters empty-panel'
    els.libraryUnits.textContent = error.message
  }
}

function syncLibraryItemInList(item) {
  if (!item?.type || !item?.itemId) return
  const index = libraryItems.findIndex((candidate) => candidate.type === item.type && candidate.itemId === item.itemId)
  if (index >= 0) libraryItems[index] = { ...libraryItems[index], ...item }
  else libraryItems.unshift(item)
}

function renderLibraryUnits() {
  els.libraryUnits.classList.remove('empty-panel')
  els.libraryUnits.innerHTML = ''
  const readUnits = currentLibraryProgress?.readUnits || {}
  const detail = document.createElement('div')
  detail.className = 'library-detail-card'
  detail.innerHTML = renderLibraryDetailSummary(currentLibraryItem, currentLibraryUnits, readUnits)
  els.libraryUnits.append(detail)
  let lastGroup = null
  for (const unit of currentLibraryUnits) {
    const groupPath = unit.groupPath || ''
    if (groupPath !== lastGroup) {
      lastGroup = groupPath
      if (groupPath) {
        const divider = document.createElement('div')
        divider.className = 'unit-group-divider'
        divider.textContent = groupPath
        els.libraryUnits.append(divider)
      }
    }
    const isRead = Boolean(readUnits[unit.unitId]?.enteredAt)
    const row = document.createElement('div')
    row.className = `chapter library-unit${isRead ? ' read-chapter' : ' unread-chapter'}${unit.mediaKind === 'subtitle' ? ' subtitle-unit' : ''}`
    row.dataset.kind = unit.mediaKind || (currentLibraryItem?.type === 'epub' ? 'epub' : '')
    row.dataset.profile = libraryProfileOf(currentLibraryItem)
    row.title = [unit.title, unit.relativePath, unit.managedPath].filter(Boolean).join('\n')
    const subtitleText = unit.subtitles?.length
      ? ` · 字幕 ${unit.subtitles.length}: ${unit.subtitles.map((subtitle) => subtitle.title || subtitle.relativePath).join(', ')}`
      : ''
    const thumbnailBadge = renderThumbnailBadge(unit.thumbnail)
    const unitMeta = unit.type === 'epub'
      ? `${unit.chapterCount || 0} 个内部章节${unit.imageCount ? ` · ${unit.imageCount} 张图片` : ''}`
      : unit.mediaKind === 'subtitle'
        ? `未匹配字幕 · ${unit.fileName || unit.unitId}${unit.size ? ` · ${formatBytes(unit.size)}` : ''}`
        : `${unit.mediaKind || unit.type || ''} · ${unit.fileName || unit.unitId}${unit.size ? ` · ${formatBytes(unit.size)}` : ''}${subtitleText}`
    const statusBadges = [
      isRead ? '已读' : '未读',
      unit.subtitles?.length ? `字幕${unit.subtitles.length}` : '',
      unit.imageCount ? `${unit.imageCount}图` : '',
      unit.mediaKind === 'gal' && unit.stepCount ? `${unit.stepCount}个脚本` : '',
    ].filter(Boolean)
    row.innerHTML = `
      <input class="unit-metadata-select" type="checkbox" value="${escapeHtml(unit.unitId)}" ${unit.mediaKind === 'audio' || unit.mediaKind === 'video' ? '' : 'disabled'} aria-label="选择章节" />
      ${renderUnitThumb(unit.thumbnail?.coverUrl || unit.cover || currentLibraryItem?.cover, unit.title)}
      <span class="chapter-copy">
        <span class="chapter-title-row">
          <span class="chapter-title" title="${escapeHtml(row.title)}">${escapeHtml(unit.title)}</span>
          ${renderUnitMediaInfo(unit.tags || [])}
        </span>
        <span class="library-unit-path" title="${escapeHtml(unitMeta)}">${escapeHtml(unitMeta)}</span>
        ${renderTagList(unit.tags || [])}${thumbnailBadge}
      </span>
      <span class="library-unit-status">${statusBadges.map((badge) => `<span>${escapeHtml(badge)}</span>`).join('')}</span>
      <button class="unit-tags secondary" type="button">标签</button>
    `
    const thumb = row.querySelector('.unit-thumb')
    if (thumb && unit.thumbnail?.previewUrl) {
      thumb.addEventListener('mouseenter', () => { thumb.src = unit.thumbnail.previewUrl })
      thumb.addEventListener('mouseleave', () => { thumb.src = unit.thumbnail.coverUrl })
    }
    row.addEventListener('click', (event) => {
      if (event.target.closest('button,input')) return
      if (unit.mediaKind === 'subtitle') return
      if (shouldOpenMediaInNewTab(event, unit.mediaKind || (currentLibraryItem?.type === 'epub' ? 'epub' : ''), libraryProfileOf(currentLibraryItem)) && currentLibraryItem) {
        openMediaRouteInNewTab({ type: currentLibraryItem.type, itemId: currentLibraryItem.itemId, unitId: unit.unitId })
        return
      }
      // 点目录里的某一本：从它自己上次读到的章节接着读（页码由 openMediaUnit 按进度恢复）。
      // 只对阅读类（EPUB/TXT）这样做；Gal、音视频、图集有各自的续播逻辑，保持原样
      const resumable = ['epub', 'text'].includes(unit.mediaKind) || currentLibraryItem?.type === 'epub'
      const savedSection = resumable ? savedUnitSection(unit.unitId) : ''
      openMediaUnit(unit.unitId, savedSection, { savedSection: Boolean(savedSection) })
    })
    row.querySelector('.unit-tags')?.addEventListener('click', (event) => {
      event.stopPropagation()
      editLibraryUnitTags(unit)
    })
    els.libraryUnits.append(row)
  }
  if (currentLibraryUnits.length === 0) {
    els.libraryUnits.className = 'chapters empty-panel'
    els.libraryUnits.textContent = '没有目录项'
  }
}

function libraryItemSummary(item) {
  const units = Array.isArray(item.mediaUnits) ? item.mediaUnits : []
  const counts = libraryUnitCounts(units)
  const typeLabel = mediaImportTypeInfo[item.type]?.label || item.type || '媒体'
  const primary = [
    `${item.unitCount || units.length || 0} 个目录项`,
    counts.video ? `视频 ${counts.video}` : '',
    counts.audio ? `音频 ${counts.audio}` : '',
    counts.imageGallery ? `图片 ${counts.imageGallery}` : '',
    counts.epub ? `EPUB ${counts.epub}` : '',
  ].filter(Boolean).join(' · ')
  const secondary = [
    (item.author || []).join(', ') || '',
    item.updatedAt ? `更新 ${formatShortDate(item.updatedAt)}` : '',
    item.itemId || '',
    item.path || item.relativePath || '',
  ].filter(Boolean).join(' · ') || '未记录作者'
  return { typeLabel, primary, secondary }
}

function libraryDisplayTitle(item = {}) {
  return item.dlsite?.title || item.extractedTitle || item.title || item.itemId || '媒体'
}

function libraryFullTitle(item = {}) {
  const displayTitle = libraryDisplayTitle(item)
  return [
    displayTitle,
    item.title && item.title !== displayTitle ? item.title : '',
    item.itemId || '',
    item.path || item.relativePath || '',
    item.dlsite?.circle ? `社团: ${item.dlsite.circle}` : '',
  ].filter(Boolean).join('\n')
}

function libraryDetailMeta(item, units) {
  const counts = libraryUnitCounts(units)
  const parts = [
    mediaImportTypeInfo[item.type]?.label || item.type,
    `${units.length} 个目录项`,
    counts.video ? `视频 ${counts.video}` : '',
    counts.audio ? `音频 ${counts.audio}` : '',
    counts.imageGallery ? `图片 ${counts.imageGallery}` : '',
    counts.epub ? `EPUB ${counts.epub}` : '',
    counts.subtitle ? `未匹配字幕 ${counts.subtitle}` : '',
  ].filter(Boolean)
  return parts.join(' · ')
}

// 详情页里标签的媒体类型：第一个非字幕章节的类型；旧 EPUB 库类型本身就是 epub
function libraryDetailKind(item, units = []) {
  if (item?.type === 'epub') return 'epub'
  return units.find((unit) => unit.mediaKind && unit.mediaKind !== 'subtitle')?.mediaKind || ''
}

function renderLibraryDetailSummary(item, units, readUnits = {}) {
  const counts = libraryUnitCounts(units)
  const readCount = units.filter((unit) => readUnits[unit.unitId]?.enteredAt).length
  const playableCount = units.filter((unit) => unit.mediaKind !== 'subtitle').length
  const history = libraryHistoryByKey.get(libraryKey(item?.type, item?.itemId))
  const displayTitle = libraryDisplayTitle(item)
  const fullTitle = libraryFullTitle(item)
  const stats = [
    ['目录项', units.length],
    ['已进入', `${readCount}/${playableCount || units.length || 0}`],
    ['视频', counts.video],
    ['音频', counts.audio],
    ['图片集', counts.imageGallery],
    ['EPUB', counts.epub],
    ['文本', counts.text],
    ['未匹配字幕', counts.subtitle],
  ]
  return `
    <div class="library-detail-cover">${renderCover(item?.cover, displayTitle)}</div>
    <div class="library-detail-main" data-kind="${escapeHtml(libraryDetailKind(item, units))}" data-profile="${escapeHtml(libraryProfileOf(item))}">
      <div class="library-detail-title" title="${escapeHtml(fullTitle)}">${escapeHtml(displayTitle)}</div>
      <div class="library-detail-subtitle" title="${escapeHtml(fullTitle)}">${escapeHtml([item?.itemId, item?.title && item.title !== displayTitle ? item.title : '', item?.updatedAt ? `更新 ${formatShortDate(item.updatedAt)}` : ''].filter(Boolean).join(' · '))}</div>
      ${history ? `<div class="library-detail-history">最近：${escapeHtml(history.lastUnitTitle || history.lastUnitId)}${historyProgressText(history) ? ` · ${escapeHtml(historyProgressText(history))}` : ''} · ${escapeHtml(formatShortDate(history.updatedAt))}</div>` : ''}
      ${renderTagList(item?.tags || [])}
      <div class="library-detail-stats">
        ${stats.map(([label, value]) => `<span><strong>${escapeHtml(value)}</strong>${escapeHtml(label)}</span>`).join('')}
      </div>
    </div>
  `
}

function libraryUnitCounts(units = []) {
  return units.reduce((counts, unit) => {
    const kind = unit.mediaKind || unit.type || 'unknown'
    if (kind === 'video') counts.video += 1
    else if (kind === 'audio') counts.audio += 1
    else if (kind === 'image-gallery') counts.imageGallery += 1
    else if (kind === 'subtitle') counts.subtitle += 1
    else if (kind === 'epub' || unit.type === 'epub') counts.epub += 1
    else if (kind === 'text') counts.text += 1
    else counts.other += 1
    return counts
  }, { video: 0, audio: 0, imageGallery: 0, subtitle: 0, epub: 0, text: 0, other: 0 })
}

function mediaKindLabel(kind) {
  const labels = {
    audio: '音频',
    video: '视频',
    'image-gallery': '图片',
    epub: 'EPUB',
    text: '文本',
    subtitle: '字幕',
    gal: 'Gal',
  }
  return labels[kind] || kind
}

function libraryKey(type, itemId) {
  return `${type || ''}\u001f${itemId || ''}`
}

function setLibraryHistory(histories = []) {
  libraryHistory = Array.isArray(histories) ? histories : []
  libraryHistoryByKey = new Map(libraryHistory.map((history) => [libraryKey(history.type, history.itemId), history]))
}

function historyProgressText(history) {
  const position = history?.position || {}
  if (position.duration > 0 && position.seconds > 0) {
    return `${formatMediaTime(position.seconds)} / ${formatMediaTime(position.duration)}`
  }
  if (position.ratio > 0) return `${Math.round(position.ratio * 100)}%`
  return ''
}

// 入口外壳：决定在哪打开。必须在任何 await 之前就 window.open，否则会被当成弹窗拦截。
async function continueLibraryItem(itemOrHistory, event) {
  if (shouldOpenMediaInNewTab(event, libraryEntryKind(itemOrHistory), libraryProfileOf(itemOrHistory))) {
    openMediaRouteInNewTab({ type: itemOrHistory.type, itemId: itemOrHistory.itemId })
    return
  }
  return resumeLibraryItem(itemOrHistory.type, itemOrHistory.itemId)
}

// 在当前标签页里按历史记录续读。新标签页启动时（URL 里没带章节）也走这里，
// 所以续读的位置和"点继续"完全一致。
async function resumeLibraryItem(type, itemId) {
  let history = libraryHistoryByKey.get(libraryKey(type, itemId))
  if (!history) {
    history = await api(`/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}/history`)
    if (history) {
      libraryHistoryByKey.set(libraryKey(type, itemId), history)
    }
  }
  await selectLibraryItem(type, itemId)
  const targetUnitId = history?.lastUnitId || currentLibraryUnits.find((unit) => unit.mediaKind !== 'subtitle')?.unitId
  if (!targetUnitId) return
  await openMediaUnit(targetUnitId, history?.lastSectionId || '', { position: history?.position || null, resume: true })
}

async function loadLibraryHistory() {
  try {
    setLoading(els.historyRefresh, true)
    const params = new URLSearchParams({
      type: els.historyType.value || 'all',
      limit: '200',
      keyword: els.historyKeyword.value.trim(),
    })
    setLibraryHistory(await api(`/api/library/history?${params}`))
    renderLibraryHistory()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.historyRefresh, false)
  }
}

function renderLibraryHistory() {
  els.historyList.classList.remove('empty-panel')
  els.historyList.innerHTML = ''
  for (const history of libraryHistory) {
    const card = document.createElement('article')
    card.className = 'card history-card'
    card.dataset.kind = libraryEntryKind(history)
    card.dataset.profile = libraryProfileOf(history)
    card.innerHTML = `
      ${renderCover(history.cover, history.title)}
      <div class="card-body">
        <div class="card-title">${escapeHtml(history.title)}</div>
        <div class="library-card-meta">${escapeHtml([mediaImportTypeInfo[history.type]?.label || history.type, history.itemId].filter(Boolean).join(' · '))}</div>
        <div class="history-last">${escapeHtml(history.lastUnitTitle || history.lastUnitId || '未记录章节')}${historyProgressText(history) ? ` · ${escapeHtml(historyProgressText(history))}` : ''}</div>
        <div class="library-card-meta">${escapeHtml(formatShortDate(history.updatedAt))} · 访问 ${history.visits || 0} 次</div>
        ${renderTagList(history.tags || [])}
        <div class="history-actions">
          <button class="history-continue" type="button">继续</button>
          <button class="history-open secondary" type="button">打开合集</button>
          <button class="history-delete danger" type="button">删除</button>
        </div>
      </div>
    `
    card.querySelector('.history-continue')?.addEventListener('click', (event) => continueLibraryItem(history, event).catch((error) => alert(error.message)))
    card.querySelector('.history-open')?.addEventListener('click', async () => {
      showView('library-view')
      await loadLibraryTypes()
      await loadLibraryItems()
      await selectLibraryItem(history.type, history.itemId)
    })
    card.querySelector('.history-delete')?.addEventListener('click', async () => {
      await api(`/api/library/items/${encodeURIComponent(history.type)}/${encodeURIComponent(history.itemId)}/history`, { method: 'DELETE' })
      await loadLibraryHistory()
    })
    els.historyList.append(card)
  }
  if (!libraryHistory.length) {
    els.historyList.className = 'cards history-list empty-panel'
    els.historyList.textContent = '暂无浏览历史'
  }
}

// 阅读会话归属哪个合集，由会话自己说了算，不能读媒体库页的当前选中项——
// 否则「A 后台播着、媒体库页点开了 B」时，A 的进度和历史会写到 B 头上。
function readerOwner(reader = currentMediaReader) {
  return reader?.item?.itemId ? reader.item : currentLibraryItem
}

function isLibraryPageOwner(owner) {
  return Boolean(owner && currentLibraryItem
    && owner.type === currentLibraryItem.type && owner.itemId === currentLibraryItem.itemId)
}

async function recordCurrentLibraryHistory({ flush = false, visit = false, position = null, reader = currentMediaReader } = {}) {
  const owner = readerOwner(reader)
  if (!owner || !reader?.unit) return null
  const unit = reader.unit
  const body = {
    title: owner.title,
    cover: owner.cover || unit.thumbnail?.coverUrl || unit.cover || '',
    tags: owner.tags || [],
    lastUnitId: unit.unitId,
    lastUnitKind: unit.mediaKind || (owner.type === 'epub' ? 'epub' : ''),
    lastUnitTitle: unit.title || unit.fileName || unit.unitId,
    lastSectionId: reader.section?.sectionId || '',
    lastSectionTitle: reader.section?.title || '',
    position: position || historyPositionForReader(reader),
    visit,
    flush,
  }
  const action = flush ? 'history-flush' : 'history'
  const record = await api(`/api/library/items/${encodeURIComponent(owner.type)}/${encodeURIComponent(owner.itemId)}/${action}`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
  libraryHistoryByKey.set(libraryKey(record.type, record.itemId), record)
  return record
}

function historyPositionForReader(reader = currentMediaReader) {
  if (reader?.type === 'audio' || reader?.type === 'video') {
    const player = document.querySelector('.stream-player audio, .stream-player video')
    const seconds = Number(player?.currentTime || 0)
    const duration = Number(player?.duration || 0)
    return {
      kind: 'time',
      seconds,
      duration: Number.isFinite(duration) ? duration : 0,
      ratio: duration > 0 ? Math.max(0, Math.min(1, seconds / duration)) : 0,
    }
  }
  return {
    kind: reader?.type || '',
    seconds: 0,
    duration: 0,
    ratio: mediaScrollRatio(),
  }
}

function renderTagList(tags = []) {
  if (!tags.length) return ''
  const prioritized = orderedDisplayTags(tags)
  const visibleCount = Math.min(Math.max(4, prioritized.priorityCount || 0), prioritized.tags.length)
  const hiddenCount = Math.max(0, prioritized.tags.length - visibleCount)
  return `<span class="tag-list${hiddenCount ? ' tag-list-collapsed' : ''}" data-collapsed="1">${prioritized.tags.map((tag, index) => `<span class="tag-pill${index >= visibleCount ? ' tag-pill-extra' : ''}" data-tag="${escapeHtml(tag)}" title="${escapeHtml(tag)}">${escapeHtml(tag)}</span>`).join('')}${hiddenCount ? `<button class="tag-toggle secondary" type="button" data-more="${hiddenCount}">+${hiddenCount}</button>` : ''}</span>`
}

function orderedDisplayTags(tags = []) {
  const source = [...tags]
  const picked = []
  const used = new Set()
  for (const key of mediaTagDisplayKeys) {
    for (const [index, tag] of source.entries()) {
      if (used.has(index)) continue
      if (tagDisplayKeyOf(tag) !== key) continue
      picked.push(tag)
      used.add(index)
    }
  }
  const rest = source.filter((_, index) => !used.has(index))
  return {
    tags: [...picked, ...rest],
    priorityCount: picked.length,
  }
}

function renderThumbnailBadge(thumbnail) {
  const status = thumbnail?.status || ''
  if (status === 'ready') return '<span class="tag-list"><span class="tag-pill thumbnail-ready">缩略图OK</span></span>'
  if (status === 'queued' || status === 'running') return '<span class="tag-list"><span class="tag-pill thumbnail-running">缩略图生成中</span></span>'
  if (status === 'failed') return '<span class="tag-list"><span class="tag-pill thumbnail-failed">缩略图失败</span></span>'
  return ''
}

async function regenerateUnitThumbnail(unit) {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId || !unit?.unitId) return
  try {
    await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/units/${encodeURIComponent(unit.unitId)}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify({ force: true }),
    })
    await selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId)
    setTimeout(() => selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId).catch(() => {}), 2500)
  } catch (error) {
    alert(error.message)
  }
}

async function regenerateLibraryThumbnails() {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId) return
  try {
    setLoading(els.libraryThumbnails, true)
    const result = await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/thumbnails`, {
      method: 'POST',
      body: JSON.stringify({ force: true }),
    })
    await selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId)
    setTimeout(() => selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId).catch(() => {}), 3500)
    if (result.externalCover?.status && !['completed', 'skipped'].includes(result.externalCover.status)) {
      alert(`DL 封面刷新失败：${result.externalCover.message || result.externalCover.status}`)
    }
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.libraryThumbnails, false)
  }
}

async function rescanUnitSubtitles(unit) {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId || !unit?.unitId) return
  try {
    await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/units/${encodeURIComponent(unit.unitId)}/subtitles`, {
      method: 'POST',
      body: '{}',
    })
    await selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId)
  } catch (error) {
    alert(error.message)
  }
}

async function rescanLibrarySubtitles() {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId) return
  try {
    setLoading(els.librarySubtitles, true)
    await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/subtitles`, {
      method: 'POST',
      body: '{}',
    })
    await selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.librarySubtitles, false)
  }
}

async function saveLibraryItemTags() {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId) return
  try {
    setLoading(els.librarySaveTags, true)
    const item = await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tags: parseTagInput(els.libraryItemTags.value) }),
    })
    currentLibraryItem = item
    await loadLibraryItems()
    await selectLibraryItem(item.type, item.itemId)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.librarySaveTags, false)
  }
}

async function editLibraryUnitTags(unit) {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId || !unit?.unitId) return
  const next = prompt('章节标签，逗号分隔', (unit.tags || []).join(', '))
  if (next === null) return
  try {
    await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/units/${encodeURIComponent(unit.unitId)}/tags`, {
      method: 'POST',
      body: JSON.stringify({ tags: parseTagInput(next) }),
    })
    await selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId)
  } catch (error) {
    alert(error.message)
  }
}

function parseTagInput(value) {
  return [...new Set(String(value || '').split(/[,\n，#]+/).map((item) => item.trim()).filter(Boolean))]
}

// options.owner      显式指定这次打开属于哪个合集（后台续播必须传，否则会跟着媒体库页的选中项跑偏）
// options.background 后台续播：不抢视图、不动媒体库页的状态
async function openMediaUnit(unitId, sectionId = '', options = {}) {
  const owner = options.owner?.itemId ? options.owner : currentLibraryItem
  if (!owner?.type || !owner?.itemId || !unitId) return
  const background = options.background === true
  if (!background) {
    const activeView = els.views.find((view) => view.classList.contains('active'))?.id
    if (activeView && activeView !== 'media-viewer-view') mediaReturnView = activeView
    showView('media-viewer-view')
  }
  try {
    currentMediaReader = null
    currentMediaRoute = null
    mediaPageIndex = 0
    mediaPageCount = 1
    els.mediaReaderBack.disabled = false
    els.mediaReaderPrev.disabled = true
    els.mediaReaderNext.disabled = true
    els.mediaSectionSelect.disabled = true
    els.mediaSectionSelect.innerHTML = '<option value="">目录</option>'
    els.mediaPagePrev.disabled = true
    els.mediaPageNext.disabled = true
    const galFrame=owner.type==='gal'?loadGalTransitionFrame(owner.itemId,sectionId):null
    if(!galFrame)setMediaViewerMode('empty')
    els.mediaReaderTitle.textContent = unitId
    els.mediaReaderMeta.textContent = '加载中...'
    if(galFrame){els.mediaReaderContent.className='media-reader-content media-gal';els.mediaReaderContent.replaceChildren(galFrame)}
    else{els.mediaReaderContent.className = 'media-reader-content empty-panel';els.mediaReaderContent.textContent = '加载中...'}
    const params = new URLSearchParams()
    if (sectionId) params.set('sectionId', sectionId)
    // Gal：这个媒体在「更多」里打开过「显示马赛克层」就一直带上（按媒体存在 localStorage 的 copymanga.gal.view.<条目 id> 里）
    if (owner.type === 'gal') {
      try { const saved = JSON.parse(localStorage.getItem(`copymanga.gal.view.${owner.itemId}`) || 'null'); if (saved?.showMosaic !== undefined) params.set('mosaic', saved.showMosaic ? '1' : '0'); if (saved?.viewRules && typeof saved.viewRules === 'object') params.set('vr', JSON.stringify(saved.viewRules)) } catch { /* 读不了就按适配器配置 */ }
    }
    const load = (requestedSection) => {
      const query = new URLSearchParams(params)
      if (requestedSection) query.set('sectionId', requestedSection); else query.delete('sectionId')
      const suffix = query.toString() ? `?${query}` : ''
      return api(`/api/library/items/${encodeURIComponent(owner.type)}/${encodeURIComponent(owner.itemId)}/reader/${encodeURIComponent(unitId)}${suffix}`)
    }
    let loaded
    try {
      loaded = await loadReaderWithRecovery({ load, type: owner.type, sectionId, resume: options.resume === true })
    } catch (error) {
      // 章节是从进度里自动带出来的（不是用户点的）：EPUB 重新导入后章节 id 可能变了，退回从这本开头打开，不报错
      if (!options.savedSection || !sectionId) throw error
      loaded = await loadReaderWithRecovery({ load, type: owner.type, sectionId: '', resume: false })
    }
    const { reader, recovered } = loaded
    currentMediaReader = reader
    // 记下这个阅读器对应的路由，并把 URL 同步过去：刷新能回到同一章，链接能直接发给别的标签页。
    // 后台续播（自动连播）也更新路由，但只有媒体浏览是当前视图时才会真的写进 URL。
    currentMediaRoute = { type: owner.type, itemId: owner.itemId, unitId, sectionId: readerRouteSectionId(reader, sectionId) }
    els.mediaReaderTitle.textContent = reader.section?.title || reader.unit?.title || unitId
    // Gal：整个媒体只有一个单元，上一章/下一章是播放页在同一级列表里的上一个/下一个脚本
    const galSteps = reader.type === 'gal' && !galIsBrowsing(reader) ? reader.sectionNavigation : null
    els.mediaReaderPrev.disabled = !(reader.navigation?.prev || galSteps?.prev)
    els.mediaReaderNext.disabled = !(reader.navigation?.next || galSteps?.next)
    const galNodeRatio = reader.type === 'gal' && isLibraryPageOwner(owner) ? currentLibraryProgress?.nodes?.[reader.section?.sectionId]?.ratio : undefined
    // jumpRatio：全书进度条拖到别的章时，要落在那一章里的这个比例上（优先于保存的进度）
    const resumeRatio = Number.isFinite(options.jumpRatio)
      ? Math.max(0, Math.min(1, options.jumpRatio))
      : galNodeRatio !== undefined
        ? galNodeRatio
        : isLibraryPageOwner(owner) ? savedReaderRatio(reader, currentLibraryProgress) : 0
    renderMediaSectionSelect(reader)
    renderMediaReader(reader, { ...options, resumeRatio })
    syncMediaHash()
    const suspendedInteraction=reader.type==='gal'&&loadInteractionReturn(owner.itemId,reader.section?.sectionId||'',reader.scene)
    await saveLibraryProgress(suspendedInteraction?Math.min(.97,resumeRatio):resumeRatio, reader)
    await recordCurrentLibraryHistory({ visit: true, reader, position: recovered ? historyPositionForReader(reader) : options.position || historyPositionForReader(reader) }).catch(() => {})
    if (isLibraryPageOwner(owner)) {
      currentLibraryProgress = await api(`/api/library/items/${encodeURIComponent(owner.type)}/${encodeURIComponent(owner.itemId)}/progress`)
      renderLibraryUnits()
    }
  } catch (error) {
    if(owner.type==='gal')clearGalTransitionFrame(owner.itemId,sectionId)
    els.mediaReaderMeta.textContent = `加载失败：${error.message}`
    setMediaViewerMode('empty')
    els.mediaReaderContent.className = 'media-reader-content empty-panel'
    els.mediaReaderContent.textContent = error.message
    syncMediaHash()   // 路由已经清空，把 URL 上残留的旧章节也清掉，免得刷新又拽回去
  }
}

function renderMediaReader(reader, options = {}) {
  syncMediaReaderThemeControl(reader.type)
  applyMediaReaderTheme()
  setMediaViewerMode(reader.type)
  if (!(reader.type === 'audio' || reader.type === 'video') && currentStreamCleanup) {
    currentStreamCleanup()
    currentStreamCleanup = null
  }
  const index = Number(reader.unit?.index || 0)
  const sectionText = reader.section ? ` · ${reader.section.index + 1}/${reader.sections?.length || 1}` : ''
  const typeLabel = mediaReaderTypeLabel(reader)
  els.mediaReaderMeta.textContent = `${reader.item?.title || currentLibraryItem?.title || ''} · ${index + 1}/${currentLibraryUnits.length}${sectionText} · ${typeLabel}`
  // 上一章的分批批次到这里就作废了，不然它的兜底定时器会继续往信息栏写字
  retireImageBatch(galleryBatch)
  if (galPlayer && reader.type !== 'gal') { galPlayer.destroy(); galPlayer = null }
  if (reader.type !== 'gal') { exitGalImmersive(); galBrowser?.destroy(); galBrowser = null }
  if (reader.type === 'html') {
    renderMediaHtml(reader, Number(options.resumeRatio) || 0)
  } else if (reader.type === 'images') {
    renderMediaImages(reader)
  } else if (reader.type === 'audio' || reader.type === 'video') {
    renderStreamMedia(reader, options)
  } else if (reader.type === 'gal') {
    renderGal(reader)
  } else {
    els.mediaReaderContent.className = 'media-reader-content empty-panel'
    els.mediaReaderContent.textContent = `暂不支持的阅读内容类型：${reader.type}`
    updateMediaPageControls()
  }
  // 「默认沉浸」：音视频在 renderStreamMedia 里自己处理（它要等播放器建好），
  // 这里只管阅读类。内容已经同步渲染完了，所以能直接进。
  if (reader.type === 'html' && !epubImmersive && immersivePref('html')) enterEpubImmersive()
  if (reader.type === 'images' && !galleryImmersive && immersivePref('images')) {
    enterGalleryImmersive(galleryImmersiveOptions(false))
  }
}

// Gal 沉浸：和别的类型同一套约定——头部由 stream-page-fullscreen 隐掉、顶栏由 stream-immersive 收起并在贴顶边时滑出，
// Esc / 退出按钮会记住「不要沉浸」的选择（remember），「返回」不改偏好。
let galImmersive = null
// 首页/分类/角色这些浏览节点（kind != player）里没有播放器，也就没有沉浸
const galIsBrowsing = (reader) => reader?.type === 'gal' && Boolean(reader.node) && reader.node.kind !== 'player'
function enterGalImmersive({ remember = false } = {}) {
  if (galImmersive || currentMediaReader?.type !== 'gal') return
  if (remember) saveImmersivePref('gal', true)
  const EDGE = 6
  const HIDE_DELAY = 1800
  let timer = null
  const setVisible = (visible) => els.app.classList.toggle('stream-chrome-visible', visible)
  const reveal = () => {
    setVisible(true)
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (els.app.querySelector('.tabs:hover')) { reveal(); return }   // 鼠标还在顶栏上就别收
      setVisible(false)
    }, HIDE_DELAY)
  }
  const onPointerMove = (event) => { if (event.clientY <= EDGE) reveal() }
  document.addEventListener('mousemove', onPointerMove)
  els.mediaViewerView.classList.add('stream-page-fullscreen')
  els.app.classList.add('stream-immersive')
  els.mediaImmersive?.classList.add('active')
  els.mediaImmersive?.blur()
  galPlayer?.setImmersive(true)
  galBrowser?.setImmersive(true)
  galImmersive = () => {
    clearTimeout(timer)
    document.removeEventListener('mousemove', onPointerMove)
    els.mediaViewerView.classList.remove('stream-page-fullscreen')
    els.app.classList.remove('stream-immersive', 'stream-chrome-visible')
    els.mediaImmersive?.classList.remove('active')
    galPlayer?.setImmersive(false)
    galBrowser?.setImmersive(false)
  }
}

function exitGalImmersive({ remember = false } = {}) {
  if (!galImmersive) return
  if (remember) saveImmersivePref('gal', false)
  const finish = galImmersive
  galImmersive = null
  finish()
}

function toggleGalImmersive() {
  if (galImmersive) exitGalImmersive({ remember: true })
  else enterGalImmersive({ remember: true })
}

// Gal 剧情播放：场景由服务端按适配器转好（规范场景 gal-scene/1），这里只管渲染。
// 续播：进度按「第几步 / 总步数」存成 scrollRatio，和别的类型共用同一套进度接口。
let galRatio = 0
let galChoices = {}   // 当前脚本里选项的选择，跟进度一起存（回看/续播要重放同一条分支）
let galBrowser = null
// 回退轨迹：从列表点进下一层（child）时，把「当前列表的完整节点 id」（含页码、筛选、排序、每页条数）记下来；
// 往上走（up：上一级 / 面包屑 / 播放页的「列表」）时，如果要去的那一层记过，就回到记下的那个完整 id，而不是服务端算的默认第 1 页。
// 同一层里换页、换筛选/排序（self）不动轨迹。按单元存在 sessionStorage（刷新页面还在，关掉标签页就没了）
const galBase = (id) => String(id || '').split('#')[0].replace(/\|[qsn]=[^|]*$/, '')
const galTrailKey = (unitId) => `copymanga.galTrail.${unitId}`
function galTrailLoad(unitId) {
  try {
    const list = JSON.parse(sessionStorage.getItem(galTrailKey(unitId)) || '[]')
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
  } catch { return [] }
}
function galTrailSave(unitId, list) {
  try { sessionStorage.setItem(galTrailKey(unitId), JSON.stringify(list.slice(-30))) } catch { /* 存不了就算了：退回默认的上一级 */ }
}
// 「相关」跳转（节点图的 related：关联，不是父子）：上一级本来是服务端算的父节点，但从相关节点点「上一级」应该回到来路——
// 跳过去时记一笔「目标 → 来路」，之后在目标节点点「上一级」（只认 reader.node.parent，面包屑不受影响）就回到来路
const galBackKey = (unitId) => `copymanga.galBack.${unitId}`
function galBackLoad(unitId) {
  try { const map = JSON.parse(sessionStorage.getItem(galBackKey(unitId)) || '{}'); return map && typeof map === 'object' ? map : {} } catch { return {} }
}
function galBackSave(unitId, map) {
  try { sessionStorage.setItem(galBackKey(unitId), JSON.stringify(Object.fromEntries(Object.entries(map).slice(-30)))) } catch { /* 存不了就退回服务端的上一级 */ }
}
// 进下一层（child / related）前记下当前列表的滚动位置，回来（up / back）时恢复；按「单元 + 节点 id」存，id 里带着页码 / 排序 / 随机种子
const galScrollKey = (unitId) => `copymanga.galScroll.${unitId}`
function galScrollMap(unitId) {
  try { const map = JSON.parse(sessionStorage.getItem(galScrollKey(unitId)) || '{}'); return map && typeof map === 'object' ? map : {} } catch { return {} }
}
function galScrollSave(unitId, nodeId, top) {
  if (!nodeId) return
  const map = galScrollMap(unitId)
  delete map[nodeId]
  map[nodeId] = Math.max(0, Math.round(top))
  try { sessionStorage.setItem(galScrollKey(unitId), JSON.stringify(Object.fromEntries(Object.entries(map).slice(-30)))) } catch { /* 存不了就回到顶部 */ }
}
// 列表的滚动容器：宽屏是 .media-reader-content 自己，窄屏（≤900px）它是 overflow:visible、整页在滚
const galScroller = () => (getComputedStyle(els.mediaReaderContent).overflowY === 'visible' ? document.scrollingElement || document.documentElement : els.mediaReaderContent)
// 脚本接着播下一个脚本（选项跳文件 / 看完接着播 NextFile）：不进导航轨迹（「列表」仍回到进来的列表），从头播；
// 连续太快地跳（脚本一开头就跳回去之类的死循环）就拒绝，播放器退回显示文字提示
const galChainTimes = []
function galChainAllowed() {
  const now = Date.now()
  while (galChainTimes.length && now - galChainTimes[0] > 4000) galChainTimes.shift()
  return galChainTimes.length < 4
}
function galChain(reader, nodeId) {
  galChainTimes.push(Date.now())
  return galNavigate(reader, nodeId, 'chain')
}
let galRestoreScroll = null   // { id, top }：renderGalBrowse 渲染到这个节点时用一次
let galPendingStart = null   // 卡片上的场景跳转点按钮：{ base（节点 id）, step }，renderGal 打开那个脚本时用一次
function galNavigate(reader, nodeId, kind = 'self', extra = null) {
  galPendingStart = kind === 'chain' ? { base: galBase(nodeId), step: 0 } : Number.isInteger(extra?.at) && extra.at > 0 ? { base: galBase(nodeId), step: extra.at, choices: extra.choices || {} } : null   // chain：脚本接着播下一个脚本——从头开始，不用那份脚本上次的进度 / 选项
  const unitId = reader.unit.unitId
  const current = reader.node?.id ?? reader.section?.sectionId ?? ''
  let target = nodeId
  galRestoreScroll = null
  if ((kind === 'child' || kind === 'related') && reader.node && reader.node.kind !== 'player') galScrollSave(unitId, current, galScroller().scrollTop)
  if (kind === 'child' || kind === 'related' || kind === 'up' || kind === 'back') {
    let trail = galTrailLoad(unitId)
    if (kind === 'back') {
      // 看完场景 / 点「列表」：回到进来时的那个列表（特殊场景、搜索结果……），不是服务端算的语义上一级；没有来路才退回 nodeId
      const from = trail.length ? trail[trail.length - 1] : ''
      target = from || nodeId
      if (from) trail = trail.slice(0, -1)
    } else if (kind === 'child' || kind === 'related') {
      trail = trail.filter((id) => galBase(id) !== galBase(current))
      trail.push(current)
      if (kind === 'related') galBackSave(unitId, { ...galBackLoad(unitId), [galBase(nodeId)]: current })
    } else {
      const back = galBackLoad(unitId)
      const from = nodeId === reader.node?.parent ? back[galBase(current)] : ''
      const wanted = from || nodeId
      if (from) { delete back[galBase(current)]; galBackSave(unitId, back) }
      const at = trail.map(galBase).lastIndexOf(galBase(wanted))
      target = wanted
      if (at >= 0) { target = trail[at]; trail = trail.slice(0, at) }
    }
    galTrailSave(unitId, trail)
  }
  if (kind === 'up' || kind === 'back') { const top = galScrollMap(unitId)[target]; if (top > 0) galRestoreScroll = { id: target, top } }
  return openUnitInSession(unitId, target)
}
const galThumbLoader = createThumbLoader({ getSettings: () => thumbSettingsFromConfig(appConfig || {}) })
// 首页/分类/角色这些浏览节点：只有选项，没有播放器。点选项 = 再取一次 reader（sectionId = 节点 id）
function renderGalBrowse(reader) {
  hideMediaDetail()
  exitWidthAdjust({ apply: false })
  exitEpubImmersive()
  retireImageBatch(galleryBatch)
  galleryBatch = null
  if (galPlayer) { galPlayer.destroy(); galPlayer = null }
  galBrowser?.destroy()
  const themeClass = applyMediaReaderTheme()
  els.mediaReaderContent.className = `media-reader-content media-gal media-gal-browse ${themeClass}`
  const owner = readerOwner(reader)
  // 首页「表情」入口：角色 + 表情预设，一个个过、一个个确认（gal-expr.js）；上一级 = 首页
  if (reader.node.kind === 'expr') {
    galBrowser = createExprReview({ container: els.mediaReaderContent, reader, viewKey: owner?.itemId || '', onOpen: (nodeId, kind) => { galNavigate(reader, nodeId, kind).catch((error) => alert(error.message)) } })
    els.mediaReaderContent.scrollTop = 0
    return
  }
  const nodes = owner && currentLibraryProgress?.itemId === owner.itemId ? currentLibraryProgress.nodes || {} : {}
  galBrowser = createGalBrowser({
    container: els.mediaReaderContent,
    reader,
    onDetails: toggleMediaDetail,
    progress: Object.fromEntries(Object.entries(nodes).map(([id, entry]) => [id, { ratio: Number(entry?.ratio) || 0, completedAt: entry?.completedAt || '' }])),
    thumbLoader: galThumbLoader,
    onOpen: (nodeId, kind, extra) => { galNavigate(reader, nodeId, kind, extra).catch((error) => alert(error.message)) },
    // 沉浸和播放页是同一套页面状态：浏览层也能进/退，切到播放页、再回列表都保持
    onToggleImmersive: toggleGalImmersive,
    onEscape: () => exitGalImmersive({ remember: true }),
    onLeave: () => { exitGalImmersive(); els.mediaReaderBack?.click() },
    onCacheStatus: () => api(`/api/library/items/gal/${encodeURIComponent(owner.itemId)}/cache-status`),
    onRefreshIndex: async () => {
      if (!owner?.itemId) return
      let saved={};try{saved=JSON.parse(localStorage.getItem(`copymanga.gal.view.${owner.itemId}`)||'null')||{}}catch{}
      return api(`/api/library/items/gal/${encodeURIComponent(owner.itemId)}/index-refresh`, {method:'POST',body:JSON.stringify({sectionId:reader.node.id,...(saved.showMosaic===undefined?{}:{showMosaic:Boolean(saved.showMosaic)}),viewRules:saved.viewRules||null})})
    },
    onCacheReload: async () => {
      galRestoreScroll={id:reader.node.id,top:galScroller().scrollTop}
      await openUnitInSession(reader.unit.unitId,reader.node.id)
    },
  })
  if (galImmersive) galBrowser.setImmersive(true)
  else if (immersivePref('gal')) enterGalImmersive()
  els.mediaReaderContent.scrollTop = 0
  if (galRestoreScroll && galRestoreScroll.id === reader.node.id) {
    const { top } = galRestoreScroll
    galRestoreScroll = null
    galScroller().scrollTop = top
    requestAnimationFrame(() => { galScroller().scrollTop = top })   // 图片还没撑开高度时先设一次不够，下一帧再设
  }
  mediaPageIndex = 0
  mediaPageCount = 1
  mediaPageStep = 1
  updateMediaPageControls()
}

function renderGal(reader) {
  hideMediaDetail()
  if (reader.node && reader.node.kind !== 'player') { renderGalBrowse(reader); return }
  galBrowser?.destroy()
  galBrowser = null
  exitWidthAdjust({ apply: false })
  exitEpubImmersive()
  retireImageBatch(galleryBatch)
  galleryBatch = null
  if (galPlayer) { galPlayer.destroy(); galPlayer = null }
  const themeClass = applyMediaReaderTheme()
  els.mediaReaderContent.className = `media-reader-content media-gal ${themeClass}`
  const owner = readerOwner(reader)
  // 每个脚本各记各的进度（progress.nodes[节点 id]）；老数据没有就退回「上次看的那个」
  const sectionId = reader.section?.sectionId || ''
  const mine = owner && currentLibraryProgress?.itemId === owner.itemId ? currentLibraryProgress : null
  const resume = mine
    ? Number(mine.nodes?.[sectionId]?.ratio ?? (mine.lastSectionId === sectionId ? mine.lastScrollRatio : 0)) || 0
    : 0
  galRatio = resume
  const interactionReturn=loadInteractionReturn(owner?.itemId||reader.itemId||reader.resourceBase||'default',sectionId,reader.scene)
  const pendingStart = interactionReturn?{base:galBase(sectionId),step:interactionReturn.step,choices:interactionReturn.choices}:galPendingStart && galBase(sectionId) === galPendingStart.base ? galPendingStart : null   // 从卡片上的跳转点进来：从那一步开始，不用上次的进度 / 选项
  galPendingStart = null
  const savedChoices = pendingStart ? {} : mine?.nodes?.[sectionId]?.choices || {}
  galChoices = pendingStart ? { ...(pendingStart.choices || {}) } : resume >= 0.98 ? {} : { ...savedChoices }
  galPlayer = createGalPlayer({
    container: els.mediaReaderContent,
    reader,
    onDetails: toggleMediaDetail,
    startRatio: pendingStart || resume >= 0.98 ? 0 : resume,   // 上次已经看完就从头来
    startStep: pendingStart ? pendingStart.step : null,   // 场景跳转点：从这一步（脚本里的步号）开始
    startChoices: pendingStart ? pendingStart.choices || {} : resume >= 0.98 ? {} : savedChoices,
    viewKey: readerOwner(reader)?.itemId || '',   // 画面放大 / 中心按媒体（条目）存
    // 台词翻译（设置页 → Gal 翻译；没启用 / 没填模型地址 = 播放器里不出「翻译」按钮）
    // 台词朗读（设置页 → Gal 朗读；TTS 服务地址用「朗读（TTS）」那组；没启用 = 播放器里不出「朗读」按钮）
    tts: appConfig?.galTtsEnabled && appConfig?.epubTtsApiBase ? { enabled: true, lookahead: appConfig.galTtsLookahead ?? 6, sourceLang: appConfig.galTranslateSourceLanguage || 'ja', targetLang: appConfig.galTranslateTargetLanguage || 'zh' } : null,
    translate: appConfig?.galTranslateEnabled && appConfig?.galTranslateApiBase ? { enabled: true, lookahead: appConfig.galTranslateLookahead ?? 40, batch: appConfig.galTranslateBatchSize ?? 15, context: appConfig.galTranslateContextSize ?? 2, color: appConfig.galTranslateColor || '' } : null,
    // 「更多 → 显示马赛克层」改了之后：按新的设置重取当前这份脚本
    onReload: () => { galNavigate(reader, reader.node?.id ?? reader.section?.sectionId ?? '', 'self').catch((error) => alert(error.message)) },
    onStep: (step, total, detail) => {
      galRatio = detail?.interaction ? Math.min(.97,ratioOfStep(step,total)) : ratioOfStep(step, total)
      scheduleLibraryProgressSave()
    },
    onChoices: (choices) => { galChoices = choices; scheduleLibraryProgressSave() },
    // 沉浸/上一话/下一话/返回属于页面层：播放器只放按钮、调这些回调
    onToggleImmersive: toggleGalImmersive,
    onEscape: () => exitGalImmersive({ remember: true }),
    chapter: {
      loadInteraction: async nodeId=>{
        const params=new URLSearchParams({sectionId:nodeId})
        try{const saved=JSON.parse(localStorage.getItem(`copymanga.gal.view.${owner.itemId}`)||'null');if(saved?.showMosaic!==undefined)params.set('mosaic',saved.showMosaic?'1':'0');if(saved?.viewRules&&typeof saved.viewRules==='object')params.set('vr',JSON.stringify(saved.viewRules))}catch{}
        return api(`/api/library/items/${encodeURIComponent(owner.type)}/${encodeURIComponent(owner.itemId)}/reader/${encodeURIComponent(reader.unit.unitId)}?${params}`)
      },
      select: nodeId => galNavigate(reader, nodeId, 'self').catch(error => alert(error.message)),
      // 脚本里的 goto（选项跳到别的脚本）：把这份标成看完，直接接着播目标脚本；返回 true = 已经跳走
      jump: async (nodeId) => {
        if (!nodeId || !galChainAllowed()) return false
        clearTimeout(libraryProgressTimer)
        galRatio = 1
        await saveLibraryProgress(1, reader).catch(() => {})
        await galChain(reader, nodeId)
        return true
      },
      canPrev: () => Boolean(mediaStepTarget('prev')),
      // 「下一话」：脚本自己说了下一个（NextFile）就跟它走，不按列表顺序
      canNext: () => Boolean(reader.scene?.next?.node) || Boolean(mediaStepTarget('next')),
      prev: () => { mediaStepTarget('prev')?.() },
      next: () => { if (reader.scene?.next?.node && galChainAllowed()) galChain(reader, reader.scene.next.node).catch((error) => alert(error.message)); else mediaStepTarget('next')?.() },
      back: () => { exitGalImmersive(); els.mediaReaderBack?.click() },
      // 「列表」回到它的上一级（首页/分类/角色），从那里选别的脚本；沉浸状态保留，进列表时自动退出
      up: reader.node?.parent != null
        ? () => { galNavigate(reader, reader.node.parent, 'back').catch((error) => alert(error.message)) }
        : null,
      // 最后一句看完（手动点下一句 / 自动播放到头）：先把「已看完」存下来（不能等 500ms 的防抖：马上就换页了，
      // 到时候 currentMediaReader 已经是列表节点），再回上一级列表；没有上一级就像「返回」一样离开这个媒体
      finish: async ({ continueNext = false } = {}) => {
        clearTimeout(libraryProgressTimer)
        galRatio = 1
        await saveLibraryProgress(1, reader).catch(() => {})
        if (reader.scene?.next?.node && galChainAllowed()) { await galChain(reader, reader.scene.next.node); return }   // 脚本自己说了下一个（NextFile）：接着播，不回列表
        const nextStep = continueNext ? mediaStepTarget('next') : null   // 「更多 → 看完后自动进入下一章」：按列表顺序进下一章
        if (nextStep) { nextStep(); return }
        if (reader.node?.parent != null) await galNavigate(reader, reader.node.parent, 'back')
        else { exitGalImmersive(); els.mediaReaderBack?.click() }
      },
    },
  })
  // 默认沉浸（和别的类型一样：没存过偏好就是开；Esc/退出会记住）。切到下一话时沿用当前沉浸状态
  if (galImmersive) galPlayer.setImmersive(true)
  else if (immersivePref('gal')) enterGalImmersive()
  mediaPageIndex = 0
  mediaPageCount = 1
  mediaPageStep = 1
  updateMediaPageControls()
}

function syncMediaReaderThemeControl(type) {
  if (!els.mediaReaderTheme) return
  if (type === 'audio' || type === 'video') {
    els.mediaReaderTheme.value = 'dark'
    els.mediaReaderTheme.disabled = true
    els.mediaReaderTheme.title = '音视频播放器使用固定深色主题'
    return
  }
  els.mediaReaderTheme.disabled = false
  els.mediaReaderTheme.title = '阅读主题'
  els.mediaReaderTheme.value = localStorage.getItem('copymanga.mediaReaderTheme') || 'light'
}

function setMediaViewerMode(type) {
  els.mediaViewerView.classList.remove(...mediaModeClasses)
  const mode = type === 'html'
    ? 'html'
    : type === 'images' || type === 'gal'
      ? type
      : type === 'audio' || type === 'video'
        ? type
        : 'empty'
  els.mediaViewerView.classList.add(`media-mode-${mode}`)
}

function renderMediaSectionSelect(reader) {
  els.mediaSectionSelect.innerHTML = ''
  for (const section of reader.sections || []) {
    const option = document.createElement('option')
    option.value = section.sectionId
    const suffix = section.type === 'gallery' ? ` · ${section.imageCount || 0} 张图` : ''
    option.textContent = `${section.index + 1}. ${section.title}${suffix}`
    els.mediaSectionSelect.append(option)
  }
  els.mediaSectionSelect.value = reader.section?.sectionId || ''
  els.mediaSectionSelect.disabled = !reader.sections?.length
}

// EPUB 封面常写成 <svg width="100%" ...><image/></svg>。这种 svg 没有固有尺寸，
// max-width:100% 把它撑满容器宽、max-height 又独立压高度，两边互不相关，比例必垮
// （实测竖版封面 400x900 被拉成 1506x650，形变 +421%）。
// 只要把 svg 盒子的比例修对就够了：内层 <image> 本来就守规矩，盒子比例对了之后
// 即使写着 preserveAspectRatio="none"，那个拉伸也成了恒等变换，不必改写作者属性。
function normalizeEpubGraphics(root) {
  const absolute = (value) => /^\d+(\.\d+)?(px)?$/.test(String(value || '').trim())
  for (const svg of root.querySelectorAll('svg')) {
    if (svg.style.aspectRatio) continue
    // 自带绝对尺寸的 svg 本来就不会垮，别去动它（动了反而会缩小）
    if (absolute(svg.getAttribute('width')) && absolute(svg.getAttribute('height'))) continue
    let w = 0
    let h = 0
    const box = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number)
    if (box.length === 4 && box[2] > 0 && box[3] > 0) {
      w = box[2]
      h = box[3]
    } else {
      // 没有 viewBox 时退而求其次，用内层图片自己声明的尺寸
      const inner = svg.querySelector('image')
      w = Number(inner?.getAttribute('width')) || 0
      h = Number(inner?.getAttribute('height')) || 0
    }
    if (w <= 0 || h <= 0) continue
    svg.style.aspectRatio = `${w} / ${h}`
    // 只有 aspect-ratio 不够：width="100%" 给了确定宽、max-height 给了确定高，
    // 两边都确定时 aspect-ratio 会被架空。width:auto 让宽度由高度反推出来。
    svg.style.width = 'auto'
  }
}

// EPUB 朗读分句在服务端做（web/library/epub-tts-sentences.mjs），阅读器接口返回的 html 里
// 每句已经包好 <span class="epub-tts-sentence" data-tts-index>，reader.sentences 是句子文本。
// 前端只负责把 span 收集起来：一句话横跨 <b>/<ruby> 等元素边界时会有多个同序号的 span。
// 朗读预生成脚本用的是同一份分句结果，所以这里绝不能再自己切——切法一变缓存就对不上。
function epubTtsBatchMaxChars() {
  return Math.max(20, Number(appConfig?.epubTtsBatchMaxChars) || 200)
}

function bindEpubTtsSentences(root, sentences) {
  const byIndex = new Map()
  for (const el of root.querySelectorAll('.epub-tts-sentence[data-tts-index]')) {
    const index = Number(el.dataset.ttsIndex)
    const list = byIndex.get(index) || []
    list.push(el)
    byIndex.set(index, list)
  }
  const bound = []
  for (const sentence of Array.isArray(sentences) ? sentences : []) {
    const elements = byIndex.get(sentence.index)
    if (!elements?.length) continue
    // index 要等于数组下标：播放循环和预加载泵都拿它当下标用
    bound.push({ text: sentence.text, flag: sentence.flag || '', index: bound.length, element: elements[0], elements })
  }
  return bound
}

// 一句话的多个 span 按各自文字长度分摊进度：整句进度 40% 就是前面的 span 满、后面的 span 空，
// 而不是每个 span 都各自填 40%
function setEpubTtsProgress(entry, ratio) {
  const total = entry.elements.reduce((sum, el) => sum + el.textContent.length, 0) || 1
  let done = 0
  for (const el of entry.elements) {
    const length = el.textContent.length || 1
    const local = Math.max(0, Math.min(1, (ratio * total - done) / length))
    el.style.setProperty('--tts-progress', `${Math.round(local * 100)}%`)
    done += length
  }
}

function renderMediaHtml(reader, resumeRatio = 0) {
  exitWidthAdjust({ apply: false })   // 换章节时参考线不能留着
  exitGalleryImmersive()              // 图集的沉浸态在 epub 上没有意义
  // 朗读跨章节续播靠 epubTtsAutoResume 这个信号：读到本章末尾时 playEpubTtsFrom
  // 会先把它置 true 再触发翻章，这里读到信号就跳过"停"，换完章节直接接着播，
  // 不然每次翻页都会被下面这行 stopEpubTts() 打断，朗读到章节末尾就断掉了。
  const resumeTts = epubTtsAutoResume
  stopEpubTts()
  epubTtsAutoResume = false
  const themeClass = applyMediaReaderTheme()
  els.mediaReaderContent.className = `media-reader-content media-html ${themeClass}`
  const pages = document.createElement('div')
  pages.className = 'media-html-pages'
  pages.innerHTML = reader.content || ''
  normalizeEpubGraphics(pages)
  epubTtsSentences = bindEpubTtsSentences(pages, reader.sentences)
  loadEpubTtsFlagMode(reader)   // 此时 currentMediaReader 可能还是上一章的，必须用传进来的 reader
  epubTtsFlagSelectSync?.()
  els.mediaReaderContent.replaceChildren(pages)
  // 续读的页码交给 layoutMediaPages 在「真正排出版面」的那一刻换算：视图还没显示时它会直接返回、
  // 页数还是 1，这时就按比例算页码只能得到第 0 页 —— 原来就是这样又回到了开头。
  mediaPendingResumeRatio = Math.max(0, Math.min(1, resumeRatio))
  requestAnimationFrame(() => {
    layoutMediaPages()
    // 沉浸态下换章不会重建控制条，页码/目录/上下章状态得在这里补一刀
    syncEpubImmersive()
    if (resumeTts && epubTtsSentences.length) playEpubTtsFrom(0, els.mediaReaderContent).catch(() => {})
    // 整章没有文字（插画页 / 扉页）：停留几秒后接着翻到下一章读，不在这里卡住
    else if (resumeTts) continueEpubTtsPastEmptySection()
  })
}

function renderMediaImages(reader) {
  exitWidthAdjust({ apply: false })   // 换章节时参考线不能留着
  exitEpubImmersive()   // epub 的分页沉浸态在图集上没有意义
  const themeClass = applyMediaReaderTheme()
  els.mediaReaderContent.className = `media-reader-content media-images ${themeClass}`
  galleryBatch = null
  if (!reader.images?.length) {
    els.mediaReaderContent.className = 'media-reader-content empty-panel'
    els.mediaReaderContent.textContent = '没有图片资源'
  } else {
    const list = document.createElement('div')
    list.className = 'media-image-list'
    applyStoredImageWidth(list)
    els.mediaReaderContent.replaceChildren(list)
    const prefix = `${reader.item?.title || currentLibraryItem?.title || ''} · ${Number(reader.unit?.index || 0) + 1}/${currentLibraryUnits.length}`
    galleryBatch = createImageBatch({
      container: list,
      onMeta: (rendered, total) => {
        els.mediaReaderMeta.textContent = `${prefix} · ${rendered}/${total} 张图`
      },
      altFor: (image, index) => image.title || `${reader.unit?.title || '图片'} ${Number(image.index ?? index) + 1}`,
    })
    galleryBatch.images = reader.images
    appendImageBatch(galleryBatch)
    // 沉浸态下切章是异步重渲染的，控制条上的章节信息要跟着走
    syncGalleryImmersive()
  }
  mediaPageIndex = 0
  mediaPageCount = 1
  mediaPageStep = 1
  updateMediaPageControls()
}

function loadSubtitleOverlaySettings() {
  try {
    const value = JSON.parse(localStorage.getItem(MEDIA_SUBTITLE_SETTINGS_KEY) || '{}')
    return normalizeSubtitleOverlaySettings(value)
  } catch {
    return normalizeSubtitleOverlaySettings({})
  }
}

function saveSubtitleOverlaySettings(settings) {
  localStorage.setItem(MEDIA_SUBTITLE_SETTINGS_KEY, JSON.stringify(normalizeSubtitleOverlaySettings(settings)))
}

function normalizeSubtitleOverlaySettings(value = {}) {
  const scale = Math.max(0.6, Math.min(3, Number(value.scale || 1)))
  // x/y 为 null 表示「没拖过，用默认位置」。不能直接 Number()——Number(null) 是 0
  // 而且 isFinite，会被钳成 4，于是光调字号也把字幕钉到左上角。
  const toPercent = (raw) => {
    if (raw === null || raw === undefined || raw === '') return null
    const n = Number(raw)
    return Number.isFinite(n) ? Math.max(4, Math.min(96, n)) : null
  }
  return {
    scale,
    x: toPercent(value.x),
    y: toPercent(value.y),
  }
}

// 字幕的参照物应该是「画面」而不是 frame：frame 常有黑边（普通态
// 1280x546 的 frame 里画面只有 971x546），同一个百分比落在画面上的
// 位置会随黑边宽度变化，全屏后字幕就横向漂了。
function subtitlePictureBox(frame, media) {
  const rect = frame?.getBoundingClientRect()
  if (!rect?.width || !rect?.height) return null
  const ar = (media?.videoWidth || 0) / (media?.videoHeight || 0)
  if (!Number.isFinite(ar) || ar <= 0) return { left: 0, top: 0, width: rect.width, height: rect.height }
  const wide = rect.width / rect.height > ar
  const width = wide ? rect.height * ar : rect.width
  const height = wide ? rect.height : rect.width / ar
  return { left: (rect.width - width) / 2, top: (rect.height - height) / 2, width, height }
}

// 24px 是按原先普通态画面高 546px 定的，折合 4.4%；换算成比例后
// 字号才会跟着画面一起放大，否则全屏时相对画面会小掉约 39%。
const SUBTITLE_HEIGHT_RATIO = 24 / 546

function applySubtitleOverlaySettings(overlay, settings = loadSubtitleOverlaySettings(), box = null) {
  const next = normalizeSubtitleOverlaySettings(settings)
  overlay.style.setProperty('--subtitle-scale', String(next.scale))
  if (box) overlay.style.setProperty('--subtitle-base', `${box.height * SUBTITLE_HEIGHT_RATIO}px`)
  if (next.x !== null && next.y !== null) {
    // 有画面盒就按画面定位（px），否则退回相对 frame 的百分比（VR 走这条）
    overlay.style.left = box ? `${box.left + (box.width * next.x) / 100}px` : `${next.x}%`
    overlay.style.top = box ? `${box.top + (box.height * next.y) / 100}px` : `${next.y}%`
    overlay.style.right = 'auto'
    overlay.style.bottom = 'auto'
    overlay.style.transform = 'translate(-50%, -50%)'
  }
  return next
}

function adjustSubtitleOverlayScale(delta, overlays = []) {
  const current = loadSubtitleOverlaySettings()
  const next = normalizeSubtitleOverlaySettings({ ...current, scale: current.scale + delta })
  saveSubtitleOverlaySettings(next)
  for (const overlay of overlays.filter(Boolean)) applySubtitleOverlaySettings(overlay, next)
}

function makeSubtitleOverlayInteractive(overlay, frame, getBox = null) {
  const box = () => (getBox ? getBox() : null)
  let settings = applySubtitleOverlaySettings(overlay, loadSubtitleOverlaySettings(), box())
  let dragging = false
  let pointerId = null
  const moveTo = (clientX, clientY) => {
    const rect = frame.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    // 拖拽的落点也要换算成画面坐标，否则存进去的百分比和回放时的参照物不一致
    const pic = box()
    const originX = rect.left + (pic ? pic.left : 0)
    const originY = rect.top + (pic ? pic.top : 0)
    const spanX = pic ? pic.width : rect.width
    const spanY = pic ? pic.height : rect.height
    if (!spanX || !spanY) return
    settings = normalizeSubtitleOverlaySettings({
      ...settings,
      x: ((clientX - originX) / spanX) * 100,
      y: ((clientY - originY) / spanY) * 100,
    })
    applySubtitleOverlaySettings(overlay, settings, box())
  }
  overlay.addEventListener('pointerdown', (event) => {
    if (event.button !== undefined && event.button !== 0) return
    dragging = true
    pointerId = event.pointerId
    overlay.setPointerCapture?.(event.pointerId)
    moveTo(event.clientX, event.clientY)
    event.preventDefault()
    event.stopPropagation()
  })
  overlay.addEventListener('pointermove', (event) => {
    if (!dragging || event.pointerId !== pointerId) return
    moveTo(event.clientX, event.clientY)
    event.preventDefault()
  })
  const finishDrag = (event) => {
    if (!dragging || event.pointerId !== pointerId) return
    dragging = false
    pointerId = null
    overlay.releasePointerCapture?.(event.pointerId)
    saveSubtitleOverlaySettings(settings)
    event.preventDefault()
  }
  overlay.addEventListener('pointerup', finishDrag)
  overlay.addEventListener('pointercancel', finishDrag)
  overlay.addEventListener('wheel', (event) => {
    event.preventDefault()
    settings = normalizeSubtitleOverlaySettings({ ...settings, scale: settings.scale + (event.deltaY < 0 ? 0.08 : -0.08) })
    saveSubtitleOverlaySettings(settings)
    applySubtitleOverlaySettings(overlay, settings, box())
  }, { passive: false })
  // 画面尺寸变了（进出沉浸、窗口缩放、视频元数据到位）就重算一次，
  // 位置和字号都是按画面比例存的，不重算会停在旧尺寸上
  return () => applySubtitleOverlaySettings(overlay, settings, box())
}

function renderStreamMedia(reader, options = {}) {
  exitReaderImmersive()   // 从 epub/图集 切到音视频时，阅读的沉浸状态必须先收干净
  // 切章会整个重建播放器，而 currentStreamCleanup 里要清沉浸类（那是给
  // 「离开播放器」准备的）。沉浸是当前的观看模式，不该被重建顺带清掉，
  // 先记下来，新播放器建好后恢复。
  const wasImmersive = els.mediaViewerView.classList.contains('stream-page-fullscreen')
  if (currentStreamCleanup) {
    currentStreamCleanup()
    currentStreamCleanup = null
  }
  const themeClass = applyMediaReaderTheme()
  els.mediaReaderContent.className = `media-reader-content media-stream ${themeClass}`
  const shell = document.createElement('div')
  shell.className = `stream-player stream-player-${reader.type}`
  const frame = document.createElement('div')
  frame.className = `stream-frame stream-frame-${reader.type}`
  const player = document.createElement(reader.type)
  player.controls = false
  player.autoplay = true
  player.preload = 'metadata'
  if (reader.type === 'video') player.crossOrigin = 'anonymous'
  player.src = reader.stream?.url || reader.unit?.streamUrl || ''
  if (reader.type === 'video') player.playsInline = true
  if (reader.type === 'audio') {
    const art = document.createElement('div')
    art.className = 'stream-audio-art'
    const thumb = reader.unit?.thumbnail?.coverUrl || reader.unit?.thumbnail?.previewUrl || ''
    if (thumb) {
      const img = document.createElement('img')
      img.src = thumb
      img.alt = ''
      img.loading = 'lazy'
      art.append(img)
    } else {
      art.textContent = 'Audio'
    }
    frame.append(art)
  }
  const playbackWarning = document.createElement('div')
  playbackWarning.className = 'stream-player-warning hidden'
  const canPlay = player.canPlayType?.(reader.unit?.contentType || '') || ''
  if (reader.unit?.contentType && !canPlay) {
    playbackWarning.classList.remove('hidden')
    playbackWarning.textContent = `当前浏览器可能不支持播放 ${reader.unit.contentType}`
  }
  const subtitleSelect = document.createElement('select')
  subtitleSelect.className = 'stream-subtitle-select'
  subtitleSelect.title = '字幕'
  const secondarySubtitleSelect = document.createElement('select')
  secondarySubtitleSelect.className = 'stream-subtitle-select stream-subtitle-select-secondary'
  secondarySubtitleSelect.title = '副字幕'
  const subtitlePathTitle = (subtitle) => subtitle?.relativePath || subtitle?.url || ''
  const noneOption = document.createElement('option')
  noneOption.value = ''
  noneOption.textContent = '无字幕'
  noneOption.title = '无字幕'
  subtitleSelect.append(noneOption)
  const secondaryNoneOption = noneOption.cloneNode(true)
  secondaryNoneOption.textContent = '无副字幕'
  secondarySubtitleSelect.append(secondaryNoneOption)
  for (const [index, subtitle] of (reader.unit?.subtitles || []).entries()) {
    const option = document.createElement('option')
    option.value = String(index)
    option.textContent = subtitle.title || subtitle.relativePath || `字幕 ${index + 1}`
    option.title = subtitlePathTitle(subtitle)
    option.dataset.path = subtitlePathTitle(subtitle)
    subtitleSelect.append(option)
    secondarySubtitleSelect.append(option.cloneNode(true))
    const track = document.createElement('track')
    track.kind = 'subtitles'
    track.label = option.textContent
    track.srclang = subtitle.language || 'zh'
    track.src = subtitle.url
    player.append(track)
  }
  const subtitleOverlay = document.createElement('div')
  subtitleOverlay.className = 'stream-subtitle-overlay hidden'
  const syncSubtitleLayout = makeSubtitleOverlayInteractive(subtitleOverlay, frame,
    () => subtitlePictureBox(frame, player))
  // frame 尺寸一变（进出沉浸、窗口缩放）就重算字幕的位置和字号
  const subtitleResizeObserver = new ResizeObserver(() => syncSubtitleLayout())
  subtitleResizeObserver.observe(frame)
  // 元数据到位前拿不到 videoWidth，算不出画面盒，到位后补一次
  player.addEventListener('loadedmetadata', () => syncSubtitleLayout())
  const selectedSubtitleIndexes = () => {
    const values = [subtitleSelect.value, secondarySubtitleSelect.value]
      .filter((value) => value !== '')
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0)
    return [...new Set(values)]
  }
  const renderStreamSubtitles = () => {
    const rows = selectedSubtitleIndexes()
      .map((index) => {
        const track = player.textTracks?.[index]
        return track ? [...(track.activeCues || [])].map((cue) => cue.text).filter(Boolean).join('\n') : ''
      })
      .filter(Boolean)
    subtitleOverlay.replaceChildren(...rows.map((text, index) => {
      const row = document.createElement('div')
      row.className = `stream-subtitle-line stream-subtitle-line-${index}`
      row.textContent = text
      return row
    }))
    subtitleOverlay.classList.toggle('hidden', !rows.length)
  }
  subtitleSelect.disabled = !reader.unit?.subtitles?.length
  secondarySubtitleSelect.disabled = !reader.unit?.subtitles?.length
  const applySubtitleSelection = () => {
    const selectedIndexes = selectedSubtitleIndexes()
    const selectedIndex = selectedIndexes[0] ?? -1
    const secondaryIndex = selectedIndexes[1] ?? -1
    const selectedSubtitle = selectedIndex >= 0 ? reader.unit?.subtitles?.[selectedIndex] : null
    const secondarySubtitle = secondaryIndex >= 0 ? reader.unit?.subtitles?.[secondaryIndex] : null
    subtitleSelect.title = selectedSubtitle ? subtitlePathTitle(selectedSubtitle) || '字幕' : '无字幕'
    secondarySubtitleSelect.title = secondarySubtitle ? subtitlePathTitle(secondarySubtitle) || '副字幕' : '无副字幕'
    for (const [index, track] of [...player.textTracks].entries()) {
      track.mode = selectedIndexes.includes(index) ? 'hidden' : 'disabled'
      track.oncuechange = renderStreamSubtitles
    }
    renderStreamSubtitles()
    setTimeout(renderStreamSubtitles, 250)
  }
  subtitleSelect.addEventListener('change', applySubtitleSelection)
  secondarySubtitleSelect.addEventListener('change', applySubtitleSelection)
  if (reader.unit?.subtitles?.length) {
    subtitleSelect.value = '0'
    secondarySubtitleSelect.value = String(defaultSecondarySubtitleIndex(reader.unit.subtitles, 0))
    setTimeout(applySubtitleSelection, 0)
  }
  const rateSelect = document.createElement('select')
  rateSelect.className = 'stream-rate-select'
  rateSelect.title = '倍速'
  const savedRate = normalizePlaybackRate(localStorage.getItem('copymanga.mediaPlaybackRate') || '1')
  for (const rate of mediaPlaybackRates) {
    const option = document.createElement('option')
    option.value = String(rate)
    option.textContent = `${rate}x`
    rateSelect.append(option)
  }
  rateSelect.value = String(savedRate)
  player.playbackRate = savedRate
  player.defaultPlaybackRate = savedRate
  rateSelect.addEventListener('change', () => {
    const rate = normalizePlaybackRate(rateSelect.value)
    player.playbackRate = rate
    player.defaultPlaybackRate = rate
    localStorage.setItem('copymanga.mediaPlaybackRate', String(rate))
  })
  // 快进快退秒数——鼠标后退/前进键（见全局 mousedown 路由）专用，日常用不到
  // 放进"更多"面板，跟倍速/字幕放一块。跟音量/倍速一样走 localStorage，不是
  // 服务端配置：这个面板里其它几个设置全是这个套路，没必要为这一个新开一套。
  const seekSecondsLabel = document.createElement('label')
  seekSecondsLabel.className = 'stream-seek-seconds-label'
  seekSecondsLabel.textContent = '快进快退秒数'
  const seekSecondsInput = document.createElement('input')
  seekSecondsInput.type = 'number'
  seekSecondsInput.className = 'stream-seek-seconds'
  seekSecondsInput.min = '1'
  seekSecondsInput.max = '120'
  seekSecondsInput.step = '1'
  seekSecondsInput.value = localStorage.getItem('copymanga.mediaSeekSeconds') || '10'
  seekSecondsInput.title = '鼠标后退/前进键快进快退的秒数'
  seekSecondsInput.addEventListener('change', () => {
    const seconds = Math.max(1, Math.min(120, Math.round(Number(seekSecondsInput.value)) || 10))
    seekSecondsInput.value = String(seconds)
    localStorage.setItem('copymanga.mediaSeekSeconds', String(seconds))
  })
  seekSecondsLabel.append(seekSecondsInput)
  const seekIndicator = document.createElement('div')
  seekIndicator.className = 'stream-seek-indicator hidden'
  let seekIndicatorTimer = null
  // 跳过去的瞬间会触发 player 自己的 timeupdate，进度条（setProgress，下面定义）
  // 跟着联动更新，不用在这里手动再同步一遍。
  const seekBy = (deltaSeconds) => {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return
    player.currentTime = Math.max(0, Math.min(player.duration, player.currentTime + deltaSeconds))
    seekIndicator.textContent = deltaSeconds > 0 ? `+${deltaSeconds}s ▶▶` : `◀◀ ${deltaSeconds}s`
    seekIndicator.classList.remove('hidden')
    clearTimeout(seekIndicatorTimer)
    seekIndicatorTimer = setTimeout(() => seekIndicator.classList.add('hidden'), 600)
  }
  const subtitleSmaller = document.createElement('button')
  subtitleSmaller.type = 'button'
  subtitleSmaller.className = 'stream-icon-button stream-subtitle-size'
  subtitleSmaller.title = '缩小字幕'
  subtitleSmaller.textContent = '字-'
  const subtitleLarger = document.createElement('button')
  subtitleLarger.type = 'button'
  subtitleLarger.className = 'stream-icon-button stream-subtitle-size'
  subtitleLarger.title = '放大字幕'
  subtitleLarger.textContent = '字+'
  const play = document.createElement('button')
  play.type = 'button'
  play.className = 'stream-icon-button stream-play'
  play.title = '播放/暂停'
  play.textContent = '▶'
  const mute = document.createElement('button')
  mute.type = 'button'
  mute.className = 'stream-icon-button stream-mute'
  mute.title = '静音'
  mute.textContent = '音'
  const fullscreen = document.createElement('button')
  fullscreen.type = 'button'
  fullscreen.className = 'stream-icon-button stream-fullscreen'
  fullscreen.title = '页面全屏'
  fullscreen.textContent = '⛶'
  const vrControls = createVrControls(reader.type === 'video')
  const loopToggle = document.createElement('button')
  loopToggle.type = 'button'
  loopToggle.className = 'stream-toggle'
  loopToggle.title = '结束后自动重播'
  loopToggle.textContent = '重播'
  const nextToggle = document.createElement('button')
  nextToggle.type = 'button'
  nextToggle.className = 'stream-toggle'
  nextToggle.title = '结束后自动下一章'
  nextToggle.textContent = '连播'
  const currentTime = document.createElement('span')
  currentTime.className = 'stream-time'
  currentTime.textContent = '00:00'
  const duration = document.createElement('span')
  duration.className = 'stream-time'
  duration.textContent = '--:--'
  const progress = document.createElement('input')
  progress.type = 'range'
  progress.className = 'stream-progress'
  progress.min = '0'
  progress.max = '1000'
  progress.step = '1'
  progress.value = '0'
  progress.title = '播放进度'
  const volume = document.createElement('input')
  volume.type = 'range'
  volume.className = 'stream-volume'
  volume.min = '0'
  volume.max = '1'
  volume.step = '0.01'
  volume.value = localStorage.getItem('copymanga.mediaVolume') || '1'
  player.volume = Math.max(0, Math.min(1, Number(volume.value) || 1))
  const setToggleState = () => {
    const loopEnabled = localStorage.getItem('copymanga.mediaAutoReplay') === '1'
    const nextEnabled = localStorage.getItem('copymanga.mediaAutoNext') === '1'
    loopToggle.classList.toggle('active', loopEnabled)
    loopToggle.setAttribute('aria-pressed', loopEnabled ? 'true' : 'false')
    nextToggle.classList.toggle('active', nextEnabled)
    nextToggle.setAttribute('aria-pressed', nextEnabled ? 'true' : 'false')
  }
  const setProgress = () => {
    currentTime.textContent = formatMediaTime(player.currentTime)
    duration.textContent = Number.isFinite(player.duration) ? formatMediaTime(player.duration) : '--:--'
    if (Number.isFinite(player.duration) && player.duration > 0 && document.activeElement !== progress) {
      progress.value = String(Math.round((player.currentTime / player.duration) * Number(progress.max)))
    }
  }
  const setPlayState = () => {
    play.textContent = player.paused ? '▶' : 'Ⅱ'
    play.title = player.paused ? '播放' : '暂停'
  }
  const setMuteState = () => {
    mute.textContent = player.muted || player.volume === 0 ? '静' : '音'
    mute.title = player.muted || player.volume === 0 ? '取消静音' : '静音'
  }
  setToggleState()
  setMuteState()
  let lastHistoryAt = 0
  let autoPlayAttempted = false
  const attemptAutoPlay = () => {
    if (autoPlayAttempted || !player.paused) return
    autoPlayAttempted = true
    player.play().catch(() => {
      playbackWarning.classList.remove('hidden')
      playbackWarning.textContent = '点击播放开始'
    })
  }
  play.addEventListener('click', () => {
    if (player.paused) player.play().catch(() => {})
    else player.pause()
  })
  player.addEventListener('click', () => {
    if (reader.type !== 'video') return
    if (player.paused) player.play().catch(() => {})
    else player.pause()
  })
  player.addEventListener('play', setPlayState)
  player.addEventListener('pause', setPlayState)
  player.addEventListener('pause', () => recordCurrentLibraryHistory({ flush: true, visit: false, reader }).catch(() => {}))
  player.addEventListener('loadedmetadata', () => {
    setProgress()
    renderStreamSubtitles()
    const seconds = Number(options.position?.seconds || 0)
    if (seconds > 0 && Number.isFinite(player.duration) && player.duration > 0) {
      player.currentTime = Math.max(0, Math.min(seconds, player.duration - 0.2))
    }
    attemptAutoPlay()
  })
  player.addEventListener('timeupdate', () => {
    setProgress()
    renderStreamSubtitles()
    const now = Date.now()
    if (now - lastHistoryAt > 5000) {
      lastHistoryAt = now
      recordCurrentLibraryHistory({ visit: false, reader }).catch(() => {})
    }
  })
  player.addEventListener('seeked', renderStreamSubtitles)
  progress.addEventListener('input', () => {
    if (!Number.isFinite(player.duration) || player.duration <= 0) return
    player.currentTime = (Number(progress.value) / Number(progress.max)) * player.duration
    setProgress()
  })
  mute.addEventListener('click', () => {
    player.muted = !player.muted
    setMuteState()
  })
  volume.addEventListener('input', () => {
    player.volume = Math.max(0, Math.min(1, Number(volume.value) || 0))
    player.muted = player.volume === 0
    localStorage.setItem('copymanga.mediaVolume', String(player.volume))
    setMuteState()
  })
  loopToggle.addEventListener('click', () => {
    const enabled = localStorage.getItem('copymanga.mediaAutoReplay') === '1'
    localStorage.setItem('copymanga.mediaAutoReplay', enabled ? '0' : '1')
    setToggleState()
  })
  nextToggle.addEventListener('click', () => {
    const enabled = localStorage.getItem('copymanga.mediaAutoNext') === '1'
    localStorage.setItem('copymanga.mediaAutoNext', enabled ? '0' : '1')
    setToggleState()
  })
  // 页面全屏的开关逻辑挪到下面和「更多面板」「贴边唤出」一起管，三者要联动
  const vrViewer = reader.type === 'video'
    ? createVrVideoViewer({ frame, player, controls: vrControls, warning: playbackWarning })
    : null
  subtitleSmaller.addEventListener('click', () => adjustSubtitleOverlayScale(-0.1, [subtitleOverlay, vrViewer?.subtitleOverlay]))
  subtitleLarger.addEventListener('click', () => adjustSubtitleOverlayScale(0.1, [subtitleOverlay, vrViewer?.subtitleOverlay]))
  const title = document.createElement('div')
  title.className = 'stream-player-title'
  title.textContent = reader.unit?.title || reader.unit?.fileName || '媒体'
  const meta = document.createElement('div')
  meta.className = 'stream-player-meta'
  meta.textContent = [
    reader.unit?.fileName || '',
    reader.unit?.contentType || '',
    reader.unit?.size ? formatBytes(reader.unit.size) : '',
    reader.stream?.streamPath || '',
  ].filter(Boolean).join(' · ')
  player.addEventListener('ended', () => {
    // 全部用闭包里的 reader，不读全局：这样 A 在后台播完时，进度/历史/续播
    // 都还认 A，即使媒体库页此刻已经切到 B。
    saveLibraryProgress(1, reader).catch(() => {})
    recordCurrentLibraryHistory({ flush: true, visit: false, reader, position: { kind: 'time', seconds: player.duration || player.currentTime || 0, duration: player.duration || 0, ratio: 1 } }).catch(() => {})
    if (localStorage.getItem('copymanga.mediaAutoReplay') === '1') {
      player.currentTime = 0
      player.play().catch(() => {})
      return
    }
    if (localStorage.getItem('copymanga.mediaAutoNext') === '1' && reader.navigation?.next) {
      // 这个播放器已经被别的会话顶掉了就别再续了（用户点了 B 的章节 = 覆盖）
      if (currentMediaReader && currentMediaReader !== reader) return
      const viewerActive = els.mediaViewerView.classList.contains('active')
      openMediaUnit(reader.navigation.next.unitId, '', {
        owner: readerOwner(reader),
        background: !viewerActive,
      })
    }
  })
  player.addEventListener('error', () => {
    const code = player.error?.code
    const suffix = code ? ` (${code})` : ''
    playbackWarning.classList.remove('hidden')
    playbackWarning.textContent = `播放失败${suffix}：浏览器不支持该编码，或媒体文件无法被当前播放器解码`
  })
  // 沉浸态会把页面头部整行压成 0（.stream-page-fullscreen > section 单行 +
  // .chapter-head display:none，都是既有规则），返回/上一章/下一章 就都够不着了。
  // 这里在控制条里补三个，行为一律委托给原来的按钮，不另起一套逻辑。
  const backBtn = document.createElement('button')
  backBtn.type = 'button'
  backBtn.className = 'stream-icon-button stream-back'
  backBtn.title = '退出全屏并返回'
  backBtn.textContent = '←'
  const prevChapter = document.createElement('button')
  prevChapter.type = 'button'
  prevChapter.className = 'stream-icon-button stream-chapter-prev'
  prevChapter.title = '上一章'
  // ⏮/⏭ 实测会渲染成缺字形方框，改用中文文本（和同条里的 音/字±/重播/连播 一致）
  prevChapter.textContent = '上章'
  prevChapter.disabled = !reader.navigation?.prev
  const nextChapter = document.createElement('button')
  nextChapter.type = 'button'
  nextChapter.className = 'stream-icon-button stream-chapter-next'
  nextChapter.title = '下一章'
  nextChapter.textContent = '下章'
  nextChapter.disabled = !reader.navigation?.next
  prevChapter.addEventListener('click', () => els.mediaReaderPrev?.click())
  nextChapter.addEventListener('click', () => els.mediaReaderNext?.click())

  // 「更多」面板：日常观看用不到的控件收进来，否则 15 个控件会折成两行、
  // 浮在画面上要占掉 20% 的高度。
  const more = document.createElement('button')
  more.type = 'button'
  more.className = 'stream-icon-button stream-more'
  more.title = '更多设置'
  more.textContent = '⚙'
  const morePanel = document.createElement('div')
  morePanel.className = 'stream-more-panel hidden'
  morePanel.append(rateSelect, subtitleSelect, secondarySubtitleSelect, subtitleSmaller,
    subtitleLarger, loopToggle, nextToggle, seekSecondsLabel, vrControls.element, vrControls.presetNote)
  const setMoreOpen = (open) => {
    morePanel.classList.toggle('hidden', !open)
    more.classList.toggle('active', open)
    more.setAttribute('aria-expanded', open ? 'true' : 'false')
  }
  setMoreOpen(false)
  more.addEventListener('click', (event) => {
    event.stopPropagation()
    setMoreOpen(morePanel.classList.contains('hidden'))
  })

  // 全屏下 .chapter-head 整个被 display:none（既有规则），标题和 meta 一起没了，
  // 而控制条里原本没有任何文字元素——音频播放时屏幕上根本不知道在放哪一首。
  // 放进 controls 而不是新建浮层：它跟着控制条一起淡入淡出，不用另写一套显隐；
  // controls 是 flex-wrap，flex-basis:100% 会让它自己占一行，不挤进度条。
  const titleInfo = document.createElement('div')
  titleInfo.className = 'stream-title-info'
  const unitTitle = reader.section?.title || reader.unit?.title || ''
  const posText = currentLibraryUnits.length
    ? `${Number(reader.unit?.index || 0) + 1}/${currentLibraryUnits.length}`
    : ''
  titleInfo.textContent = [unitTitle, posText].filter(Boolean).join(' · ')
  // 长标题截断后鼠标悬停能看全文，顺带把合集名也带上
  titleInfo.title = [reader.item?.title || currentLibraryItem?.title || '', unitTitle, posText]
    .filter(Boolean).join('\n')
  titleInfo.hidden = !titleInfo.textContent

  const controls = document.createElement('div')
  controls.className = 'stream-extra-controls'
  controls.append(titleInfo, backBtn, prevChapter, play, nextChapter, currentTime, progress, duration,
    mute, volume, vrControls.presetElement, more, fullscreen)

  // —— 页面全屏下的「贴边唤出」——
  // 鼠标贴近上/下边缘才显示顶栏和控制条，移开后延时收起。
  const EDGE = 72
  const HIDE_DELAY = 2400
  let chromeTimer = null
  const inFullscreen = () => els.mediaViewerView.classList.contains('stream-page-fullscreen')
  // 这些情况下不能收起，否则会打断正在进行的操作。
  // 焦点只认 select：原生下拉展开时焦点在它身上，收起会直接关掉下拉；
  // 而按钮点完焦点也会留在上面，若一并算作「占用」，点一次 ⛶ 之后
  // 控制条就再也不会自动隐藏了。
  const chromeHeld = () => !morePanel.classList.contains('hidden')
    || document.activeElement?.tagName === 'SELECT'
    || controls.matches(':hover')
    || morePanel.matches(':hover')
  const setChromeVisible = (visible) => els.app.classList.toggle('stream-chrome-visible', visible)
  const scheduleHide = () => {
    clearTimeout(chromeTimer)
    chromeTimer = setTimeout(() => {
      if (chromeHeld()) { scheduleHide(); return }
      setChromeVisible(false)
    }, HIDE_DELAY)
  }
  const revealChrome = () => {
    setChromeVisible(true)
    scheduleHide()
  }
  const onPointerMove = (event) => {
    if (!inFullscreen()) return
    const nearEdge = event.clientY <= EDGE || event.clientY >= window.innerHeight - EDGE
    if (nearEdge) revealChrome()
  }
  // 触屏没有 hover，点画面即切换显隐
  const onFrameTap = () => {
    if (!inFullscreen()) return
    if (els.app.classList.contains('stream-chrome-visible')) setChromeVisible(false)
    else revealChrome()
  }
  document.addEventListener('mousemove', onPointerMove)

  const setImmersive = (active, { remember = false } = {}) => {
    els.mediaViewerView.classList.toggle('stream-page-fullscreen', active)
    // 顶栏在 .media-viewer-view 外面（挂在 .content 下），只能靠 #app 上的类去管
    els.app.classList.toggle('stream-immersive', active)
    fullscreen.classList.toggle('active', active)
    els.mediaImmersive?.classList.toggle('active', active)
    fullscreen.title = active ? '退出页面全屏' : '页面全屏'
    if (remember) saveImmersivePref(reader.type, active)
    clearTimeout(chromeTimer)
    if (active) revealChrome()
    else { setChromeVisible(false); setMoreOpen(false) }
  }
  // 头部的「沉浸」按钮和播放器里的 ⛶ 是同一个开关，统一入口
  currentStreamImmersiveToggle = (active) => setImmersive(active, { remember: true })
  fullscreen.addEventListener('click', () => setImmersive(!inFullscreen(), { remember: true }))
  // 返回 = 退出全屏 + 回上一个视图。顺序不能反：showView 之后再清沉浸类，
  // 媒体库页会短暂地顶着 fixed 顶栏和满屏类渲染一帧。
  backBtn.addEventListener('click', () => {
    setImmersive(false)
    els.mediaReaderBack?.click()
  })
  // 沉浸态下「返回」按钮在 chapter-head 里被隐藏了，没有 Esc 就只能靠
  // 自动隐藏的 ⛶ 退出，手感很差
  const onKeyDown = (event) => {
    if (event.key !== 'Escape' || !inFullscreen()) return
    if (!morePanel.classList.contains('hidden')) { setMoreOpen(false); return }
    setImmersive(false, { remember: true })
  }
  document.addEventListener('keydown', onKeyDown)
  controls.addEventListener('click', (event) => event.stopPropagation())
  morePanel.addEventListener('click', (event) => event.stopPropagation())
  // 点画面：面板开着就先关面板（不误触播放/暂停），否则走显隐切换
  frame.addEventListener('click', () => {
    if (!morePanel.classList.contains('hidden')) { setMoreOpen(false); return }
    onFrameTap()
  })
  if (reader.type === 'video') {
    player.addEventListener('dblclick', () => setImmersive(!inFullscreen()))
  }

  frame.append(player, subtitleOverlay, seekIndicator, morePanel, controls)
  shell.append(title, frame, playbackWarning, meta)
  els.mediaReaderContent.replaceChildren(shell)
  // 只在播放视图仍然在前台时恢复：后台续播（用户已经切去媒体库）时
  // 强行加沉浸类会让库页顶着满屏样式和 fixed 顶栏渲染。
  // wasImmersive 管切章保状态，immersivePref 管「默认沉浸」的首次进入。
  const inForeground = els.mediaViewerView.classList.contains('active')
  if ((wasImmersive || immersivePref(reader.type)) && inForeground) setImmersive(true)
  setTimeout(attemptAutoPlay, 0)
  currentStreamSeekBy = seekBy
  currentStreamCleanup = () => {
    document.removeEventListener('mousemove', onPointerMove)
    document.removeEventListener('keydown', onKeyDown)
    subtitleResizeObserver.disconnect()
    clearTimeout(chromeTimer)
    clearTimeout(seekIndicatorTimer)
    currentStreamImmersiveToggle = null
    currentStreamSeekBy = null
    els.mediaViewerView.classList.remove('stream-page-fullscreen')
    els.app.classList.remove('stream-immersive', 'stream-chrome-visible')
    els.mediaImmersive?.classList.remove('active')
    vrViewer?.destroy()
  }
  mediaPageIndex = 0
  mediaPageCount = 1
  mediaPageStep = 1
  updateMediaPageControls()
}

function createVrControls(visible) {
  const wrap = document.createElement('span')
  wrap.className = 'stream-vr-controls'
  wrap.hidden = !visible
  const makeSelect = (className, title, options, value) => {
    const select = document.createElement('select')
    select.className = className
    select.title = title
    for (const [optionValue, label] of options) {
      const option = document.createElement('option')
      option.value = optionValue
      option.textContent = label
      select.append(option)
    }
    select.value = options.some(([optionValue]) => optionValue === value) ? value : options[0][0]
    return select
  }
  const legacy = legacyVrModeToState(localStorage.getItem('copymanga.mediaVrMode') || '')
  const projection = makeSelect('stream-vr-mode', '投影', [
    ['off', '普通'],
    ['equirect360', '360'],
    ['equirect180', '180'],
    ['fisheye180', '鱼眼180'],
    ['dualfisheye180', '双鱼眼'],
    ['flat', '平面'],
  ], localStorage.getItem('copymanga.mediaVrProjection') || legacy.projection)
  const layout = makeSelect('stream-vr-layout', '布局', [
    ['mono', '单画面'],
    ['sbs', '左右'],
    ['tb', '上下'],
  ], localStorage.getItem('copymanga.mediaVrLayout') || legacy.layout)
  const eye = makeSelect('stream-vr-eye', '眼睛', [
    ['left', '左/上'],
    ['right', '右/下'],
  ], localStorage.getItem('copymanga.mediaVrEye') || legacy.eye)
  const mirror = document.createElement('button')
  mirror.type = 'button'
  mirror.className = 'stream-toggle stream-vr-correction'
  mirror.title = '水平镜像'
  mirror.textContent = '镜像'
  const flipY = document.createElement('button')
  flipY.type = 'button'
  flipY.className = 'stream-toggle stream-vr-correction'
  flipY.title = '上下翻转'
  flipY.textContent = '上下翻'
  const setPressed = (button, pressed) => {
    button.dataset.active = pressed ? '1' : '0'
    button.classList.toggle('active', pressed)
  }
  setPressed(mirror, (localStorage.getItem('copymanga.mediaVrMirrorX') || legacy.mirrorX) === '1')
  setPressed(flipY, (localStorage.getItem('copymanga.mediaVrFlipY') || legacy.flipY) === '1')
  wrap.append(projection, layout, eye, mirror, flipY)
  const value = () => ({
    projection: projection.value,
    layout: layout.value,
    eye: eye.value,
    mirrorX: mirror.dataset.active === '1',
    flipY: flipY.dataset.active === '1',
  })

  // —— 预设 ——
  // 片源格式不止一种（180左右 / 360单画面 / 鱼眼…），每换一种要动 3~4 个控件，
  // 单个持久化槽位只记得最后一次。所以存具名预设，主控制条上一个下拉直接切。
  // 「关闭 3D」只改投影：实测另外 4 项与开关无关（setActive 只看 projection），
  // 不动它们才能在切回预设前保住手动微调过的值。
  const OFF = '__off__'
  const CUSTOM = '__custom__'
  const sameState = (a, b) => !!a && !!b && ['projection', 'layout', 'eye', 'mirrorX', 'flipY']
    .every((key) => a[key] === b[key])
  const presetSelect = document.createElement('select')
  presetSelect.className = 'stream-vr-preset'
  presetSelect.title = '3D 预设'
  presetSelect.hidden = !visible
  const presetNote = document.createElement('span')
  presetNote.className = 'stream-vr-preset-note'

  const nameInput = document.createElement('input')
  nameInput.className = 'stream-vr-preset-name'
  nameInput.placeholder = '预设名称'
  const noteInput = document.createElement('input')
  noteInput.className = 'stream-vr-preset-desc'
  noteInput.placeholder = '什么场景用（可空）'
  const saveBtn = document.createElement('button')
  saveBtn.type = 'button'
  saveBtn.className = 'stream-toggle stream-vr-preset-save'
  saveBtn.textContent = '存为预设'
  const deleteBtn = document.createElement('button')
  deleteBtn.type = 'button'
  deleteBtn.className = 'stream-toggle stream-vr-preset-delete'
  deleteBtn.textContent = '删除'
  const presetForm = document.createElement('span')
  presetForm.className = 'stream-vr-preset-form'
  presetForm.append(nameInput, noteInput, saveBtn, deleteBtn)
  wrap.append(presetForm)

  const loadPresets = () => {
    try {
      const list = JSON.parse(localStorage.getItem('copymanga.mediaVrPresets') || '[]')
      return Array.isArray(list) ? list.filter((item) => item && item.name && item.state) : []
    } catch {
      return []
    }
  }
  const savePresets = (list) => {
    localStorage.setItem('copymanga.mediaVrPresets', JSON.stringify(list))
  }
  const renderPresets = () => {
    const list = loadPresets()
    const current = value()
    const match = list.find((item) => sameState(item.state, current))
    presetSelect.innerHTML = ''
    const add = (optionValue, label, title) => {
      const option = document.createElement('option')
      option.value = optionValue
      option.textContent = label
      if (title) option.title = title
      presetSelect.append(option)
      return option
    }
    add(OFF, '关闭 3D', '只把投影切成普通，其余设置原样保留')
    for (const item of list) add(item.name, item.name, item.note || '')
    // 当前状态不属于任何预设时才给个「自定义」占位，否则下拉里一直挂个没用的项
    const isOff = current.projection === 'off'
    if (!match && !isOff) add(CUSTOM, '自定义', '当前设置还没存成预设')
    presetSelect.value = isOff ? OFF : (match ? match.name : CUSTOM)
    const active = list.find((item) => item.name === presetSelect.value)
    presetNote.textContent = active?.note || ''
    presetNote.hidden = !active?.note
    deleteBtn.disabled = !active
    if (active) {
      nameInput.value = active.name
      noteInput.value = active.note || ''
    }
  }

  const save = () => {
    const state = value()
    localStorage.setItem('copymanga.mediaVrProjection', state.projection)
    localStorage.setItem('copymanga.mediaVrLayout', state.layout)
    localStorage.setItem('copymanga.mediaVrEye', state.eye)
    localStorage.setItem('copymanga.mediaVrMirrorX', state.mirrorX ? '1' : '0')
    localStorage.setItem('copymanga.mediaVrFlipY', state.flipY ? '1' : '0')
  }
  // 先渲染一次：onChange 只有视频路径会接，不能把首次填充依赖在它身上
  renderPresets()
  return {
    element: wrap,
    presetElement: presetSelect,
    presetNote,
    presetSelect,
    nameInput,
    noteInput,
    saveBtn,
    deleteBtn,
    projection,
    layout,
    eye,
    mirror,
    flipY,
    value,
    save,
    onChange(callback) {
      const emit = () => {
        save()
        renderPresets()
        callback(value())
      }
      projection.addEventListener('change', emit)
      layout.addEventListener('change', emit)
      eye.addEventListener('change', emit)
      mirror.addEventListener('click', () => {
        setPressed(mirror, mirror.dataset.active !== '1')
        emit()
      })
      flipY.addEventListener('click', () => {
        setPressed(flipY, flipY.dataset.active !== '1')
        emit()
      })
      const applyState = (state) => {
        projection.value = state.projection
        layout.value = state.layout
        eye.value = state.eye
        setPressed(mirror, state.mirrorX)
        setPressed(flipY, state.flipY)
      }
      presetSelect.addEventListener('change', () => {
        const picked = presetSelect.value
        if (picked === CUSTOM) return
        if (picked === OFF) projection.value = 'off'
        else {
          const hit = loadPresets().find((item) => item.name === picked)
          if (!hit) return
          applyState(hit.state)
        }
        emit()
      })
      saveBtn.addEventListener('click', () => {
        const name = nameInput.value.trim()
        if (!name) { nameInput.focus(); return }
        // 预设名就是身份，重名直接覆盖——比默默存出两个同名项好懂
        const list = loadPresets().filter((item) => item.name !== name)
        list.push({ name, note: noteInput.value.trim(), state: value() })
        savePresets(list)
        renderPresets()
        presetSelect.value = name
        renderPresets()
      })
      deleteBtn.addEventListener('click', () => {
        const name = presetSelect.value
        if (name === OFF || name === CUSTOM) return
        savePresets(loadPresets().filter((item) => item.name !== name))
        nameInput.value = ''
        noteInput.value = ''
        renderPresets()
      })
      renderPresets()
    },
  }
}

function legacyVrModeToState(mode) {
  const state = { projection: 'off', layout: 'mono', eye: 'left', mirrorX: '', flipY: '' }
  if (!mode || mode === 'off') return state
  if (mode.startsWith('flat')) state.projection = 'flat'
  else state.projection = 'equirect360'
  if (mode.includes('sbs')) state.layout = 'sbs'
  if (mode.includes('tb')) state.layout = 'tb'
  if (mode.endsWith('right') || mode.endsWith('bottom')) state.eye = 'right'
  if (mode.includes('mirror-x')) state.mirrorX = '1'
  if (mode.includes('flip-y')) state.flipY = '1'
  return state
}

function defaultSecondarySubtitleIndex(subtitles = [], primaryIndex = 0) {
  if (!Array.isArray(subtitles) || subtitles.length < 2) return ''
  const zh = subtitles.findIndex((subtitle, index) => (
    index !== primaryIndex &&
    (/zh|chi|chs|cht|cn/i.test(String(subtitle?.language || '')) ||
      /AI\.zh|中文|简体|繁体/i.test(String(subtitle?.title || '')))
  ))
  if (zh >= 0) return zh
  const next = subtitles.findIndex((_, index) => index !== primaryIndex)
  return next >= 0 ? next : ''
}

function createVrVideoViewer({ frame, player, controls, warning }) {
  const canvas = document.createElement('canvas')
  canvas.className = 'stream-vr-canvas'
  canvas.hidden = true
  const subtitleOverlay = document.createElement('div')
  subtitleOverlay.className = 'stream-vr-subtitles'
  subtitleOverlay.hidden = true
  makeSubtitleOverlayInteractive(subtitleOverlay, frame)
  frame.insertBefore(canvas, player.nextSibling)
  frame.insertBefore(subtitleOverlay, canvas.nextSibling)
  const state = {
    active: false,
    initialized: false,
    dragging: false,
    lastX: 0,
    lastY: 0,
    yaw: 0,
    pitch: 0,
    fov: Math.PI / 2.6,
    raf: 0,
    gl: null,
    program: null,
    texture: null,
    buffer: null,
    locations: null,
    vrState: controls.value(),
  }
  const showWarning = (message) => {
    warning.classList.remove('hidden')
    warning.textContent = message
  }
  const setVrState = (value) => {
    state.vrState = value || controls.value()
    setActive(state.vrState.projection !== 'off')
  }
  const setActive = (active) => {
    if (active && !initVr()) return
    state.active = active
    player.classList.toggle('stream-video-hidden', active)
    canvas.hidden = !active
    subtitleOverlay.hidden = !active
    if (active) {
      resizeVrCanvas(canvas)
      renderVr()
    } else if (state.raf) {
      cancelAnimationFrame(state.raf)
      state.raf = 0
    }
  }
  controls.onChange(setVrState)
  if (state.vrState.projection !== 'off') {
    setTimeout(() => setVrState(controls.value()), 0)
  }
  canvas.addEventListener('pointerdown', (event) => {
    state.dragging = true
    state.lastX = event.clientX
    state.lastY = event.clientY
    canvas.setPointerCapture?.(event.pointerId)
  })
  canvas.addEventListener('pointermove', (event) => {
    if (!state.dragging) return
    const dx = event.clientX - state.lastX
    const dy = event.clientY - state.lastY
    state.lastX = event.clientX
    state.lastY = event.clientY
    state.yaw -= dx * 0.005
    state.pitch = Math.max(-1.45, Math.min(1.45, state.pitch - dy * 0.005))
  })
  canvas.addEventListener('pointerup', (event) => {
    state.dragging = false
    canvas.releasePointerCapture?.(event.pointerId)
  })
  canvas.addEventListener('pointercancel', () => {
    state.dragging = false
  })
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault()
    state.fov = Math.max(Math.PI / 5, Math.min(Math.PI * 0.82, state.fov + event.deltaY * 0.001))
  }, { passive: false })
  const resizeHandler = () => {
    if (state.active) resizeVrCanvas(canvas)
  }
  window.addEventListener('resize', resizeHandler)
  function initVr() {
    if (state.initialized) return true
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false })
    if (!gl) {
      showWarning('当前浏览器不支持 WebGL，无法打开 3D 全景模式')
      return false
    }
    const program = createVrProgram(gl)
    if (!program) {
      showWarning('3D 全景模式初始化失败')
      return false
    }
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,
      1, -1,
      -1, 1,
      1, 1,
    ]), gl.STATIC_DRAW)
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    state.gl = gl
    state.program = program
    state.buffer = buffer
    state.texture = texture
    state.locations = {
      position: gl.getAttribLocation(program, 'a_position'),
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      yaw: gl.getUniformLocation(program, 'u_yaw'),
      pitch: gl.getUniformLocation(program, 'u_pitch'),
      fov: gl.getUniformLocation(program, 'u_fov'),
      projection: gl.getUniformLocation(program, 'u_projection'),
      layout: gl.getUniformLocation(program, 'u_layout'),
      eye: gl.getUniformLocation(program, 'u_eye'),
      mirrorX: gl.getUniformLocation(program, 'u_mirror_x'),
      flipY: gl.getUniformLocation(program, 'u_flip_y'),
      texture: gl.getUniformLocation(program, 'u_texture'),
    }
    state.initialized = true
    return true
  }
  function renderVr() {
    if (!state.active || !state.gl) return
    resizeVrCanvas(canvas)
    const gl = state.gl
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.useProgram(state.program)
    gl.bindBuffer(gl.ARRAY_BUFFER, state.buffer)
    gl.enableVertexAttribArray(state.locations.position)
    gl.vertexAttribPointer(state.locations.position, 2, gl.FLOAT, false, 0, 0)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, state.texture)
    if (player.readyState >= 2 && player.videoWidth > 0 && player.videoHeight > 0) {
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, player)
      } catch {
        showWarning('3D 全景模式无法读取当前视频帧，可能是浏览器限制或视频源不支持')
        setActive(false)
        return
      }
    }
    gl.uniform1i(state.locations.texture, 0)
    gl.uniform2f(state.locations.resolution, canvas.width, canvas.height)
    gl.uniform1f(state.locations.yaw, state.yaw)
    gl.uniform1f(state.locations.pitch, state.pitch)
    gl.uniform1f(state.locations.fov, state.fov)
    gl.uniform1i(state.locations.projection, vrProjectionCode(state.vrState.projection))
    gl.uniform1i(state.locations.layout, vrLayoutCode(state.vrState.layout))
    gl.uniform1i(state.locations.eye, state.vrState.eye === 'right' ? 1 : 0)
    gl.uniform1i(state.locations.mirrorX, state.vrState.mirrorX ? 1 : 0)
    gl.uniform1i(state.locations.flipY, state.vrState.flipY ? 1 : 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    renderVrSubtitles(player, subtitleOverlay)
    state.raf = requestAnimationFrame(renderVr)
  }
  return {
    destroy() {
      setActive(false)
      const gl = state.gl
      if (gl) {
        if (state.texture) gl.deleteTexture(state.texture)
        if (state.buffer) gl.deleteBuffer(state.buffer)
        if (state.program) gl.deleteProgram(state.program)
      }
      window.removeEventListener('resize', resizeHandler)
      canvas.remove()
      subtitleOverlay.remove()
    },
    subtitleOverlay,
    setMode: (mode) => setVrState(legacyVrModeToState(mode)),
  }
}

function vrProjectionCode(value) {
  return {
    equirect360: 1,
    equirect180: 2,
    fisheye180: 3,
    dualfisheye180: 4,
    flat: 20,
  }[value] || 0
}

function vrLayoutCode(value) {
  return {
    mono: 0,
    sbs: 1,
    tb: 2,
  }[value] || 0
}

function renderVrSubtitles(player, subtitleOverlay) {
  const cues = []
  for (const track of player.textTracks || []) {
    if (track.mode !== 'showing' && track.mode !== 'hidden') continue
    for (const cue of track.activeCues || []) cues.push(cue.text || '')
  }
  subtitleOverlay.textContent = cues.filter(Boolean).join('\n')
  subtitleOverlay.classList.toggle('hidden', !subtitleOverlay.textContent)
}

function resizeVrCanvas(canvas) {
  const rect = canvas.getBoundingClientRect()
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.max(1, Math.floor(rect.width * ratio))
  const height = Math.max(1, Math.floor(rect.height * ratio))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
}

function createVrProgram(gl) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, `
    attribute vec2 a_position;
    varying vec2 v_uv;
    void main() {
      v_uv = a_position * 0.5 + 0.5;
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `)
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D u_texture;
    uniform vec2 u_resolution;
    uniform float u_yaw;
    uniform float u_pitch;
    uniform float u_fov;
    uniform int u_projection;
    uniform int u_layout;
    uniform int u_eye;
    uniform bool u_mirror_x;
    uniform bool u_flip_y;
    varying vec2 v_uv;
    const float PI = 3.141592653589793;

    vec3 rotateX(vec3 value, float angle) {
      float c = cos(angle);
      float s = sin(angle);
      return vec3(value.x, value.y * c - value.z * s, value.y * s + value.z * c);
    }

    vec3 rotateY(vec3 value, float angle) {
      float c = cos(angle);
      float s = sin(angle);
      return vec3(value.x * c + value.z * s, value.y, -value.x * s + value.z * c);
    }

    vec2 sourceCoord(vec2 coord) {
      if (u_mirror_x) coord.x = 1.0 - coord.x;
      if (u_flip_y) coord.y = 1.0 - coord.y;
      if (u_layout == 1) coord.x = coord.x * 0.5 + (u_eye == 1 ? 0.5 : 0.0);
      if (u_layout == 2) coord.y = coord.y * 0.5 + (u_eye == 1 ? 0.5 : 0.0);
      return coord;
    }

    vec3 equirectCoord(vec3 dir, bool halfDome) {
      float lon = atan(dir.x, -dir.z);
      float lat = asin(clamp(dir.y, -1.0, 1.0));
      if (halfDome && abs(lon) > PI * 0.5) return vec3(0.0, 0.0, 0.0);
      float x = halfDome ? lon / PI + 0.5 : lon / (2.0 * PI) + 0.5;
      return vec3(x, 0.5 - lat / PI, 1.0);
    }

    vec3 fisheyeCoord(vec3 dir, bool dual) {
      bool back = dir.z > 0.0;
      vec3 viewDir = back ? vec3(-dir.x, dir.y, -dir.z) : dir;
      float theta = acos(clamp(-viewDir.z, -1.0, 1.0));
      if (theta > PI * 0.5) return vec3(0.0, 0.0, 0.0);
      float phi = atan(viewDir.y, viewDir.x);
      float radius = theta / (PI * 0.5) * 0.5;
      vec2 center = dual ? vec2(back ? 0.75 : 0.25, 0.5) : vec2(0.5, 0.5);
      float scale = dual ? 0.5 : 1.0;
      return vec3(center + vec2(cos(phi), sin(phi)) * radius * scale, 1.0);
    }

    void main() {
      vec2 ndc = v_uv * 2.0 - 1.0;
      if (u_projection >= 20) {
        gl_FragColor = texture2D(u_texture, sourceCoord(v_uv));
        return;
      }
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      float scale = tan(u_fov * 0.5);
      vec3 dir = normalize(vec3(ndc.x * aspect * scale, -ndc.y * scale, -1.0));
      dir = rotateY(rotateX(dir, u_pitch), u_yaw);
      vec3 projected = u_projection == 2
        ? equirectCoord(dir, true)
        : u_projection == 3
          ? fisheyeCoord(dir, false)
          : u_projection == 4
            ? fisheyeCoord(dir, true)
            : equirectCoord(dir, false);
      if (projected.z < 0.5) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }
      gl_FragColor = texture2D(u_texture, sourceCoord(projected.xy));
    }
  `)
  if (!vertex || !fragment) return null
  const program = gl.createProgram()
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  return program
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

function normalizePlaybackRate(value) {
  const rate = Number(value)
  if (!Number.isFinite(rate)) return 1
  return mediaPlaybackRates.reduce((best, item) => (
    Math.abs(item - rate) < Math.abs(best - rate) ? item : best
  ), 1)
}

function formatMediaTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function mediaReaderTypeLabel(reader) {
  if (reader.type === 'images') return `${reader.images?.length || 0} 张图`
  if (reader.type === 'gal') return reader.node && reader.node.kind !== 'player' ? `Gal · ${reader.node.title}` : `Gal · ${reader.scene?.steps?.length || 0} 步`
  if (reader.type === 'audio') return `音频${reader.unit?.size ? ` · ${formatBytes(reader.unit.size)}` : ''}`
  if (reader.type === 'video') return `视频${reader.unit?.size ? ` · ${formatBytes(reader.unit.size)}` : ''}`
  return '文本'
}

// 阅读宽度存本地而不是服务端配置：这个值该跟屏幕走，
// 台式机和笔记本共用一个服务端值会互相打架。
const EPUB_WIDTH_KEY = 'copymanga.epubPageWidth'

function loadEpubPageWidth() {
  const raw = Number(localStorage.getItem(EPUB_WIDTH_KEY))
  return Number.isFinite(raw) && raw >= 320 ? raw : 0   // 0 = 不限制，铺满
}

function saveEpubPageWidth(width) {
  if (width > 0) localStorage.setItem(EPUB_WIDTH_KEY, String(Math.round(width)))
  else localStorage.removeItem(EPUB_WIDTH_KEY)
}

// 重排会让同一个页码指向不同内容。重排前记下视口左上角那个元素，
// 重排后滚回它所在的页，读者才不会"调个宽度就不知道跳哪去了"。
function mediaPageAnchor() {
  const content = els.mediaReaderContent
  const rect = content.getBoundingClientRect()
  for (let dy = 24; dy < Math.min(rect.height, 400); dy += 40) {
    for (let dx = 24; dx < Math.min(rect.width, 300); dx += 40) {
      const el = document.elementFromPoint(rect.left + dx, rect.top + dy)
      if (el && el !== content && content.contains(el)) return el
    }
  }
  return null
}

// 进度里这个阅读器（unit + 章节）上次读到的比例。优先用每个 unit 自己记的位置（同一合集多本 EPUB
// 各读各的），老数据没有就退回合集级的「最后一次」，但必须 unit 和章节都对得上才算。
function savedReaderRatio(reader, progress) {
  const unitId = reader?.unit?.unitId || ''
  const sectionId = reader?.section?.sectionId || ''
  if (!progress || !unitId) return 0
  const own = progress.readUnits?.[unitId]
  if (own && typeof own.lastScrollRatio === 'number') return own.lastSectionId === sectionId ? own.lastScrollRatio : 0
  if (progress.lastUnitId && progress.lastUnitId !== unitId) return 0
  return progress.lastSectionId === sectionId ? Number(progress.lastScrollRatio) || 0 : 0
}

// 从目录点开某个 unit 时该落到哪一章：这个 unit 自己上次读到的章节；没有记录就空（= 从头）
function savedUnitSection(unitId, progress = currentLibraryProgress) {
  const own = progress?.readUnits?.[unitId]
  if (own && typeof own.lastScrollRatio === 'number') return own.lastSectionId || ''
  return progress?.lastUnitId === unitId ? progress.lastSectionId || '' : ''
}

function restoreMediaPageAnchor(anchor) {
  if (!anchor || !anchor.isConnected) return false
  const content = els.mediaReaderContent
  // 锚点相对内容起点的横向偏移，换算成页码
  const offset = content.scrollLeft + (anchor.getBoundingClientRect().left - content.getBoundingClientRect().left)
  const page = Math.round(offset / Math.max(1, mediaPageStep))
  mediaPageIndex = Math.max(0, Math.min(page, mediaPageCount - 1))
  content.scrollLeft = mediaPageScrollLeft(mediaPageIndex)
  return true
}

function layoutMediaPages({ anchor = null } = {}) {
  const content = els.mediaReaderContent
  const pages = content.querySelector('.media-html-pages')
  if (!pages) return
  // 宽度必须量父容器：content 自己被 --media-page-width 驱动的 max-width 限制着，
  // 拿它量就是拿"上一轮的结果"当这一轮的输入，会一路自我收缩
  //（实测首次布局时 clientWidth 还是 0，算出 320 写死，之后再也回不到铺满）。
  const host = content.parentElement || content
  const frame = host.clientWidth
  // 视图还没布局出来（切到别的 tab、首帧）时先不算，等真正可见时会再调一次
  if (frame < 100) return
  const gap = Math.max(24, Math.min(48, Math.round(frame * 0.06)))
  const available = Math.max(320, frame - 56)
  const limit = loadEpubPageWidth()
  const pageWidth = limit > 0 ? Math.max(320, Math.min(limit, available)) : available
  // 左右留白：padding 加在多列元素上（内容盒仍是 pageWidth，所以栏宽和翻页步长不变），
  // 视口相应放宽到 pageWidth + 2*gutter。gutter 必须 <= gap，否则视口右边会
  // 多出 gutter-gap 的空间，把下一栏的开头露出来。
  const gutter = Math.min(28, gap)
  content.style.setProperty('--media-page-width', `${pageWidth}px`)
  content.style.setProperty('--media-page-gap', `${gap}px`)
  content.style.setProperty('--media-page-gutter', `${gutter}px`)
  // 视口是 border-box，左右边框也吃 max-width：不加回来的话真实栏宽是 pageWidth-2，
  // 而步长按 pageWidth 算，每翻一页多滚 2px，翻到后面整页越来越往左偏。
  const chromeX = Math.max(0, content.offsetWidth - content.clientWidth)
  content.style.setProperty('--media-page-port', `${pageWidth + gutter * 2 + chromeX}px`)
  pages.style.removeProperty('--media-page-width')
  pages.style.removeProperty('--media-page-gap')
  pages.style.removeProperty('--media-page-pad-x')
  // 步长按排版后真实的栏宽量，不靠推算：边框、浏览器缩放下的小数栏宽（799.5px 之类）
  // 只要和推算值差一点点，翻几十页就会累积成肉眼可见的偏移。视口固定只放一栏，
  // 多列元素去掉左右 padding 的内容宽度就是栏宽。
  const pagesStyle = getComputedStyle(pages)
  const columnWidth = pages.getBoundingClientRect().width - (parseFloat(pagesStyle.paddingLeft) || 0) - (parseFloat(pagesStyle.paddingRight) || 0)
  mediaPageStep = (columnWidth > 0 ? columnWidth : pageWidth) + gap
  mediaMaxScrollLeft = Math.max(0, content.scrollWidth - content.clientWidth)
  mediaPageCount = mediaMaxScrollLeft <= 0 ? 1 : Math.ceil(mediaMaxScrollLeft / mediaPageStep) + 1
  if (mediaPendingResumeRatio !== null) {
    mediaPageIndex = Math.round(mediaPendingResumeRatio * Math.max(mediaPageCount - 1, 0))
    mediaPendingResumeRatio = null
    content.scrollLeft = mediaPageScrollLeft(mediaPageIndex)
  } else if (!restoreMediaPageAnchor(anchor)) {
    mediaPageIndex = Math.max(0, Math.min(mediaPageIndex, mediaPageCount - 1))
    content.scrollLeft = mediaPageScrollLeft(mediaPageIndex)
  }
  updateMediaPageControls()
}

// 沉浸态「上一章/下一章」的目标。EPUB 的书内章节是 section，unit 是「同一条目
// 里相邻的 epub 文件」—— 单文件 EPUB 的 navigation 恒为 null，只认它的话上下章
// 永远是灰的。优先级和 #media-page-next 保持一致：先 section，再 unit。
// 图集（stream-media）没有 sectionNavigation，自然退回 unit 级，行为不变。
function mediaStepTarget(direction) {
  const section = currentMediaReader?.sectionNavigation?.[direction]
  if (section && currentMediaReader?.unit?.unitId) {
    return () => openUnitInSession(currentMediaReader.unit.unitId, section.sectionId)
  }
  const unit = currentMediaReader?.navigation?.[direction]
  if (unit) return () => openUnitInSession(unit.unitId)
  return null
}

// 沉浸是阅读/观看的默认姿势，但必须记住用户的选择：硬性「每次都强制进沉浸」
// 会让人按了 Esc、翻到下一章又被塞回去，永远退不出来。
// 按内容类型分开记 —— 看视频想沉浸、翻 EPUB 想查目录，是合理组合。
const IMMERSIVE_PREF_KEY = 'copymanga.immersivePref'

function immersivePref(kind) {
  if (!kind) return false
  try {
    const all = JSON.parse(localStorage.getItem(IMMERSIVE_PREF_KEY) || '{}')
    return all[kind] !== false   // 没存过 = 开，这就是「默认沉浸」的初值
  } catch {
    return true
  }
}

function saveImmersivePref(kind, on) {
  if (!kind) return
  let all = {}
  try {
    all = JSON.parse(localStorage.getItem(IMMERSIVE_PREF_KEY) || '{}')
  } catch {
    all = {}
  }
  all[kind] = Boolean(on)
  localStorage.setItem(IMMERSIVE_PREF_KEY, JSON.stringify(all))
}

// 沉浸态下目录下拉的数据源，口径和 mediaStepTarget 一致：
// EPUB 用书内 section，媒体库图集/音视频用 unit。默认沉浸之后头部那个
// #media-section-select 一直是藏着的，不补这个就跳不了章。
function mediaTocEntries() {
  const reader = currentMediaReader
  if ((reader?.sections?.length || 0) > 1 && reader?.unit?.unitId) {
    return {
      current: reader.section?.sectionId || '',
      items: reader.sections.map((section) => ({ id: section.sectionId, title: `${section.index + 1}. ${section.title}` })),
      go: (id) => openUnitInSession(reader.unit.unitId, id),
    }
  }
  if (currentLibraryUnits.length > 1) {
    return {
      current: reader?.unit?.unitId || '',
      items: currentLibraryUnits.map((unit, index) => ({ id: unit.unitId, title: `${index + 1}. ${unit.title}` })),
      go: (id) => openUnitInSession(id),
    }
  }
  return null
}

function makeImmersiveToc() {
  const select = document.createElement('select')
  select.className = 'immersive-toc'
  select.title = '目录'
  select.addEventListener('change', () => {
    const toc = mediaTocEntries()
    if (toc && select.value) toc.go(select.value)
  })
  return select
}

function syncImmersiveToc(select) {
  const toc = mediaTocEntries()
  if (!toc) {
    select.hidden = true
    return
  }
  select.hidden = false
  // 只有条目真的变了才重建，不然每次 syncInfo 都会把展开的下拉关掉
  const signature = toc.items.map((item) => `${item.id} ${item.title}`).join('')
  if (select.dataset.signature !== signature) {
    select.dataset.signature = signature
    select.replaceChildren(...toc.items.map((item) => {
      const option = document.createElement('option')
      option.value = item.id
      option.textContent = item.title
      return option
    }))
  }
  select.value = toc.current
}

function setMediaPage(pageIndex, { save = true } = {}) {
  if (currentMediaReader?.type !== 'html') return
  mediaPageIndex = Math.max(0, Math.min(pageIndex, mediaPageCount - 1))
  els.mediaReaderContent.scrollTo({ left: mediaPageScrollLeft(mediaPageIndex), top: 0, behavior: 'smooth' })
  updateMediaPageControls()
  if (save) scheduleLibraryProgressSave()
}

function mediaPageScrollLeft(pageIndex) {
  return Math.max(0, Math.min(mediaMaxScrollLeft, pageIndex * mediaPageStep))
}

// —— 全书进度（按字数加权）——
// 阅读器一次只加载一章，别的章节没排版、不知道有几页，所以全书位置按字数估算：
//   全书位置 =（前面各章字数 + 本章已读比例 × 本章字数）/ 全书字数
// 每章字数由服务端算好放在 reader.sections[].chars（见 web/library/section-weights.mjs）。
// chars 为 0 的章节（「图片集」之类）不占进度条的长度。
let epubBookSliderSync = null

function epubBookLayout(reader = currentMediaReader) {
  const sections = reader?.type === 'html' ? reader.sections || [] : []
  const total = sections.reduce((sum, section) => sum + Math.max(0, Number(section.chars) || 0), 0)
  if (!total) return null
  let before = 0
  const spans = sections.map((section) => {
    const chars = Math.max(0, Number(section.chars) || 0)
    const span = { section, start: before / total, size: chars / total }
    before += chars
    return span
  })
  return { total, spans }
}

function mediaPageRatio() {
  return mediaPageCount <= 1 ? 0 : Math.max(0, Math.min(1, mediaPageIndex / (mediaPageCount - 1)))
}

function epubBookPosition(reader = currentMediaReader) {
  const layout = epubBookLayout(reader)
  const span = layout?.spans.find((entry) => entry.section.sectionId === reader?.section?.sectionId)
  if (!span) return null
  return Math.max(0, Math.min(1, span.start + mediaPageRatio() * span.size))
}

// 全书位置 -> 落在哪一章、章内比例多少
function epubBookTarget(position, reader = currentMediaReader) {
  const layout = epubBookLayout(reader)
  if (!layout) return null
  const weighted = layout.spans.filter((entry) => entry.size > 0)
  const t = Math.max(0, Math.min(1, position))
  const span = weighted.find((entry) => t < entry.start + entry.size) || weighted[weighted.length - 1]
  return { section: span.section, ratio: Math.max(0, Math.min(1, (t - span.start) / span.size)) }
}

function jumpToEpubBookPosition(position) {
  const target = epubBookTarget(position)
  const reader = currentMediaReader
  if (!target || !reader?.unit?.unitId) return
  // 正在朗读：拖进度条 = 换地方读，先停下（不然下一句会把页面拽回朗读的位置）
  epubTtsAutoResume = false
  stopEpubTts()
  if (target.section.sectionId === reader.section?.sectionId) {
    setMediaPage(Math.round(target.ratio * Math.max(mediaPageCount - 1, 0)))
    return
  }
  openUnitInSession(reader.unit.unitId, target.section.sectionId, { jumpRatio: target.ratio })
}

// 原来是 enterEpubImmersive 里的局部闭包，挪到模块级——它只依赖模块级状态
// （mediaPageIndex/mediaPageCount）和模块级函数（setMediaPage/mediaStepTarget），
// 没有任何真正需要闭包的东西。挪出来是因为鼠标后退/前进键的全局路由需要
// 在沉浸阅读器之外也能调用翻页，不想为了复用这几行再重新实现一遍。
function goPage(delta) {
  const next = mediaPageIndex + delta
  if (next >= 0 && next <= mediaPageCount - 1) { setMediaPage(next); return }
  if (delta < 0) { openPreviousChapterAtEnd(); return }
  mediaStepTarget('next')?.()
}

// 在本章第一页再往回翻：落到上一章的最后一页（「上一页」的意思），而不是上一章的第一页。
// 「上章」按钮仍然是到上一章开头（mediaStepTarget）。上一处是合集里的上一本时，到那本书最后一章（跳过「图片集」）的最后一页
function openPreviousChapterAtEnd() {
  const reader = currentMediaReader
  const section = reader?.sectionNavigation?.prev
  if (section && reader?.unit?.unitId) return openUnitInSession(reader.unit.unitId, section.sectionId, { jumpRatio: 1 })
  const unit = reader?.navigation?.prev
  if (!unit?.unitId) return null
  const sections = Array.isArray(unit.sections) ? unit.sections : []
  const last = [...sections].reverse().find((entry) => entry?.type !== 'gallery')
  return openUnitInSession(unit.unitId, last?.sectionId || '', { jumpRatio: 1 })
}

// EPUB 沉浸阅读。隐藏顶栏/头部那套直接复用视频的 stream-immersive +
// stream-page-fullscreen —— 那些规则里针对 .stream-player / media-stream 的部分
// 对 epub 是空操作，而「隐藏 chapter-head、section 单行、顶栏 fixed」正好就是要的。
let epubImmersive = null
let epubImmersiveSync = null

function epubImmersiveActive() {
  return Boolean(epubImmersive)
}

// 沉浸态下换章是异步重渲染的，控制条上的页码/目录/上下章状态要跟着走
function syncEpubImmersive() {
  epubImmersiveSync?.()
}

function exitEpubImmersive({ remember = false } = {}) {
  if (!epubImmersive) return
  if (remember) saveImmersivePref('html', false)
  const finish = epubImmersive
  epubImmersive = null
  epubImmersiveSync = null
  epubTtsFlagSelectSync = null
  finish()
}

// —— EPUB 朗读播放控制器 ——
// epubTtsSentences 由 renderMediaHtml 在每次换章节/切书时重新赋值（bindEpubTtsSentences）。
// epubTtsAutoResume 是跨章节续读的信号：读到本章末尾时先把它置 true 再触发翻章，
// renderMediaHtml 里读到这个信号就跳过"停"直接从新章节第 0 句继续播，不然
// 每次翻页都会被 renderMediaHtml 开头的 stopEpubTts() 打断。
let epubTtsSentences = []
// 朗读倍速是浏览器端的 audio.playbackRate，缓存的音频本身不变；单独存一个 key，不和视频倍速互相影响
const EPUB_TTS_RATE_KEY = 'copymanga.epubTtsRate'
let epubTtsRate = normalizePlaybackRate(localStorage.getItem(EPUB_TTS_RATE_KEY) || '1')

function applyEpubTtsRate(audio) {
  audio.defaultPlaybackRate = epubTtsRate
  audio.playbackRate = epubTtsRate
}

// 朗读音量（百分比）。<=100 走 audio.volume，和以前完全一样；>100 浏览器的 volume 上限是 1，
// 只能走 Web Audio 的 GainNode 放大（可能削波，所以上限 300）。
// createMediaElementSource 对同一个 audio 只能调一次、调了就改走 Web Audio，所以只在需要放大时才接；
// 已经接过的 audio 之后一律用增益控制（包括调回 <=100）。每句都是新建的 Audio，下一句自然回到 volume 路径。
const EPUB_TTS_VOLUME_KEY = 'copymanga.epubTtsVolume'
const EPUB_TTS_VOLUME_MIN = 50
const EPUB_TTS_VOLUME_MAX = 300
const normalizeEpubTtsVolume = (value) => {
  const number = Math.round(Number(value))
  return Number.isFinite(number) ? Math.min(EPUB_TTS_VOLUME_MAX, Math.max(EPUB_TTS_VOLUME_MIN, number)) : 100
}
let epubTtsVolume = normalizeEpubTtsVolume(localStorage.getItem(EPUB_TTS_VOLUME_KEY) || 100)

// 句尾留白：服务端发朗读音频时在句尾补的静音（毫秒）。倍速 != 1 时浏览器的变速算法会吃掉音频末尾
// 一小截，GSV 的句子末尾没有留白，被吃的就是最后几个字；补的静音越长越不容易吃到字，但句间停顿也越长。
// 和倍速/音量一样存本机；通过 ?pad= 带给服务端（见 server.mjs 的 /tts-chunk/<hash>.wav）。
const EPUB_TTS_TAIL_KEY = 'copymanga.epubTtsTailPad'
const EPUB_TTS_TAIL_DEFAULT = 300
const EPUB_TTS_TAIL_MAX = 1000
const normalizeEpubTtsTail = (value) => {
  const number = Math.round(Number(value) / 50) * 50
  return Number.isFinite(number) ? Math.min(EPUB_TTS_TAIL_MAX, Math.max(0, number)) : EPUB_TTS_TAIL_DEFAULT
}
let epubTtsTailPad = normalizeEpubTtsTail(localStorage.getItem(EPUB_TTS_TAIL_KEY) ?? EPUB_TTS_TAIL_DEFAULT)

// 整章没有文字（插画页 / 扉页）时，连续朗读在这一章停留几秒再自动翻到下一章（0 = 不停留）。存本机
const EPUB_TTS_EMPTY_DWELL_KEY = 'copymanga.epubTtsEmptyDwell'
const EPUB_TTS_EMPTY_DWELL_DEFAULT = 3
const EPUB_TTS_EMPTY_DWELL_MAX = 10
const normalizeEpubTtsEmptyDwell = (value) => {
  const number = Math.round(Number(value) * 2) / 2
  return Number.isFinite(number) ? Math.min(EPUB_TTS_EMPTY_DWELL_MAX, Math.max(0, number)) : EPUB_TTS_EMPTY_DWELL_DEFAULT
}
let epubTtsEmptyDwell = normalizeEpubTtsEmptyDwell(localStorage.getItem(EPUB_TTS_EMPTY_DWELL_KEY) ?? EPUB_TTS_EMPTY_DWELL_DEFAULT)
let epubTtsDwellTimer = null
let epubTtsStatusSync = null   // 沉浸条上的朗读状态提示（「本章没有文字，3 秒后继续」），不在沉浸态时为 null

function setEpubTtsStatus(text) {
  epubTtsStatusSync?.(text || '')
}

// 朗读自动翻章的目标：先书内下一节，再合集里的下一本。跳过「图片集」（全书插图汇总的虚拟章节，
// 不是正文，翻进去朗读就停了）。返回 { unitId, sectionId }，没有下一处返回 null
function epubTtsNextLocation(reader) {
  const section = reader?.sectionNavigation?.next
  if (section && section.type !== 'gallery' && reader?.unit?.unitId) return { unitId: reader.unit.unitId, sectionId: section.sectionId }
  const unit = reader?.navigation?.next
  if (unit?.unitId) return { unitId: unit.unitId, sectionId: '' }
  return null
}

function epubTtsAdvance() {
  const target = epubTtsNextLocation(currentMediaReader)
  if (!target) return false
  epubTtsAutoResume = true
  openUnitInSession(target.unitId, target.sectionId)
  return true
}

// 整章没有可读的句子：停留 epubTtsEmptyDwell 秒（让人看一眼插图）后保持朗读状态翻到下一章。
// 停留期间算「正在朗读」：点「朗读」= 暂停，会取消这次翻章
function continueEpubTtsPastEmptySection() {
  const target = epubTtsNextLocation(currentMediaReader)
  if (!target) { stopEpubTts(); return }
  const runToken = ++epubTtsRunToken
  epubTtsPlaying = true
  epubTtsToggleBtn?.classList.add('active')
  const go = () => {
    epubTtsDwellTimer = null
    if (!epubTtsPlaying || runToken !== epubTtsRunToken) return
    setEpubTtsStatus('')
    epubTtsAdvance()
  }
  if (epubTtsEmptyDwell > 0) {
    setEpubTtsStatus(`本章没有文字，${epubTtsEmptyDwell} 秒后继续`)
    epubTtsDwellTimer = setTimeout(go, epubTtsEmptyDwell * 1000)
  } else {
    go()
  }
}

// —— 下一章预加载 ——
// 本章的句子都排进预加载之后，提前把下一章开头的几句也生成好：音频按「文本 + 音色」缓存在服务端，
// 真翻到下一章时直接命中缓存，章与章之间不用等第一句现生成。只做「提前生成」，不播放。
// 下一章没有文字（插画章）就继续往后找，最多看 EPUB_TTS_LOOKAHEAD_HOPS 章。
const EPUB_TTS_NEXT_SECTION_SENTENCES = 5
const EPUB_TTS_LOOKAHEAD_HOPS = 3
let epubTtsLookaheadKey = ''

function epubTtsSpeaksIn(sentences, entry) {
  if (!entry?.text) return false
  if (epubTtsFlagMode === 'all') return true
  if (!sentences.some((item) => item?.flag)) return true
  return entry.flag === epubTtsFlagMode
}

async function prefetchNextSectionTts(token) {
  const reader = currentMediaReader
  const owner = readerOwner(reader)
  const itemId = epubTtsItemId()
  if (!owner || !itemId) return
  let location = epubTtsNextLocation(reader)
  for (let hop = 0; location && hop < EPUB_TTS_LOOKAHEAD_HOPS; hop++) {
    const key = `${itemId}:${location.unitId}:${location.sectionId}`
    if (key === epubTtsLookaheadKey) return   // 这一章已经预加载过了
    const query = location.sectionId ? `?sectionId=${encodeURIComponent(location.sectionId)}` : ''
    let next
    try {
      next = await api(`/api/library/items/${encodeURIComponent(owner.type)}/${encodeURIComponent(owner.itemId)}/reader/${encodeURIComponent(location.unitId)}${query}`)
    } catch {
      return
    }
    if (!epubTtsPlaying || token !== epubTtsPrefetchToken || next?.type !== 'html') return
    const sentences = Array.isArray(next.sentences) ? next.sentences : []
    const picked = sentences.filter((entry) => epubTtsSpeaksIn(sentences, entry)).slice(0, EPUB_TTS_NEXT_SECTION_SENTENCES)
    if (picked.length) {
      epubTtsLookaheadKey = key
      const maxChars = epubTtsBatchMaxChars()
      const maxBatch = epubTtsMaxBatchSentences()
      // 和本章的预加载一样攒批、占并发坑位；服务端缓存命中的句子不会再打 GSV
      for (let start = 0; start < picked.length;) {
        const batch = []
        let total = 0
        while (start < picked.length && batch.length < maxBatch && (!batch.length || total + picked[start].text.length <= maxChars)) {
          total += picked[start].text.length
          batch.push(picked[start++])
        }
        await epubTtsAcquireSlot()
        try {
          if (!epubTtsPlaying || token !== epubTtsPrefetchToken) return
          await fetch(`/api/epub/${itemId}/tts-chunk`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ texts: batch.map((entry) => entry.text), flags: batch.map((entry) => entry.flag || '') }),
          }).then((res) => res.json()).catch(() => null)
        } finally {
          epubTtsReleaseSlot()
        }
      }
      return
    }
    location = epubTtsNextLocation(next)
  }
}

function epubTtsAudioUrl(url) {
  return `${url}${url.includes('?') ? '&' : '?'}pad=${epubTtsTailPad}`
}
let epubTtsAudioContext = null

function applyEpubTtsVolume(audio) {
  const ratio = epubTtsVolume / 100
  if (!audio._ttsGain && ratio <= 1) {
    audio.volume = ratio
    return
  }
  try {
    if (!audio._ttsGain) {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) { audio.volume = 1; return }
      if (!epubTtsAudioContext) epubTtsAudioContext = new Ctx()
      const gain = epubTtsAudioContext.createGain()
      epubTtsAudioContext.createMediaElementSource(audio).connect(gain).connect(epubTtsAudioContext.destination)
      audio._ttsGain = gain
      audio.volume = 1
    }
    if (epubTtsAudioContext.state === 'suspended') epubTtsAudioContext.resume().catch(() => {})
    audio._ttsGain.gain.value = ratio
  } catch {
    audio.volume = 1   // Web Audio 不可用就退回原音量，不影响朗读
  }
}

// 朗读范围：服务端按配置的「flag 规则」给每个句子打了 flag（比如对照本的 ja / zh），页面显示不看 flag，
// 这里只决定读哪些。'all' = 全部；否则只读 flag 等于所选值的句子。按书分别记在浏览器里。
// 这一章里一个带 flag 的句子都没有（规则没命中，普通的书）就当没有分类，全部照读。
let epubTtsFlagMode = 'all'
let epubTtsCurrentIndex = 0
let epubTtsRunToken = 0
let epubTtsFlagSelectSync = null

function epubTtsFlagKey(reader = currentMediaReader) {
  const item = reader?.item
  return item ? `copymanga.epubTtsFlag:${item.type || ''}:${item.itemId || ''}` : ''
}

function epubTtsSectionFlags() {
  return [...new Set(epubTtsSentences.map((entry) => entry?.flag).filter(Boolean))]
}

function loadEpubTtsFlagMode(reader) {
  const key = epubTtsFlagKey(reader)
  epubTtsFlagMode = (key && localStorage.getItem(key)) || 'all'
}

function epubTtsSpeaks(entry) {
  if (!entry) return false
  if (epubTtsFlagMode === 'all') return true
  if (!epubTtsSentences.some((item) => item?.flag)) return true
  return entry.flag === epubTtsFlagMode
}
let epubTtsPlaying = false
let epubTtsAutoResume = false
let epubTtsCurrentAudio = null
let epubTtsToggleBtn = null
let epubTtsSelectionBtn = null

// 客户端自己维护在途请求数，跟服务端 epubTtsMaxConcurrency 对齐——服务端的
// withEpubTtsConcurrencyLimit 只保证真正打到 TTS 的请求不超量，但如果客户端
// 这边不管不顾地疯狂发 /api/epub/.../tts-chunk，预加载泵会把一整章剩下的句子
// 瞬间全排进服务端队列，等于没有"预读多远"这个限制了。这里在请求真正发出去
// 之前先占一个坑位，没有空位就排队等，直接决定了预加载泵能跑多快多远。
let epubTtsInFlight = 0
const epubTtsSlotWaiters = []

function epubTtsMaxConcurrencyClient() {
  return Math.max(1, Number(appConfig?.epubTtsMaxConcurrency) || 1)
}

async function epubTtsAcquireSlot() {
  if (epubTtsInFlight >= epubTtsMaxConcurrencyClient()) {
    await new Promise((resolve) => epubTtsSlotWaiters.push(resolve))
  }
  epubTtsInFlight++
}

function epubTtsReleaseSlot() {
  epubTtsInFlight--
  epubTtsSlotWaiters.shift()?.()
}

function epubTtsMaxBatchSentences() {
  return Math.max(1, Number(appConfig?.epubTtsBatchMaxSentences) || 5)
}

// 预加载泵每轮递增一次批次序号，用来控制这一轮朗读会话是否还有效——暂停/
// 切换朗读目标时让旧的泵自然退出，不会跟新一轮朗读抢坑位、抢句子。
let epubTtsPrefetchToken = 0

function epubTtsConfigured() {
  // speaker_audio/prompt_audio 现在允许留空——GSV-TTS-Lite 服务端本来就
  // 支持这两个留空时落回它自己的 DEFAULT_SPEAKER_AUDIO/
  // DEFAULT_PROMPT_AUDIO 环境变量（见 web/library/epub-tts.mjs）。这里
  // 只要求配了 apiBase，具体参考音频能不能用交给服务端判断，不在前端
  // 这层提前拦死。
  return Boolean(appConfig?.epubTtsApiBase)
}

function epubTtsItemId() {
  return currentMediaReader?.item?.itemId || ''
}

function clearEpubTtsHighlight() {
  for (const el of document.querySelectorAll('.epub-tts-sentence.epub-tts-current')) el.classList.remove('epub-tts-current')
}

function stopEpubTts() {
  epubTtsPlaying = false
  epubTtsRunToken++
  if (epubTtsDwellTimer) { clearTimeout(epubTtsDwellTimer); epubTtsDwellTimer = null }
  setEpubTtsStatus('')
  epubTtsPrefetchToken++ // 让还在跑/排队的预加载泵发现自己过期了，尽快退出
  if (epubTtsCurrentAudio) {
    epubTtsCurrentAudio.pause()
    epubTtsCurrentAudio.src = ''
    epubTtsCurrentAudio = null
  }
  clearEpubTtsHighlight()
  epubTtsToggleBtn?.classList.remove('active')
  epubTtsSelectionBtn?.classList.remove('active')
}

// 从当前可视列范围里找第一个句子——"从当前页开始读"不是从全书第一句开始。
function findEpubTtsStartIndex(content) {
  const rect = content.getBoundingClientRect()
  for (const entry of epubTtsSentences) {
    if (!entry || !epubTtsSpeaks(entry)) continue
    const r = entry.element.getBoundingClientRect()
    if (r.width > 0 && r.right > rect.left + 1 && r.left < rect.left + content.clientWidth - 1) return entry.index
  }
  return epubTtsSentences.findIndex((entry) => entry && epubTtsSpeaks(entry))
}

// 纯粹发一次 /tts-chunk 请求、把结果落到 epubTtsSentences 上，不处理并发坑位——
// 调用前必须确保已经拿到了一个坑位，调用完（无论成败）由调用方自己释放。
// 拆成这一层单独的原因：泵和"紧急认领单句"两条路径都要发请求，但“谁来占坑位”
// 不一样（泵自己占、紧急路径临时占），如果这层自己占坑位，两条路径叠加调用
// 就会变成重复占用——占了两次却只释放一次，坑位会一路漏下去，占满之后所有
// 后续请求永远卡在排队，表现成朗读放到某一句就彻底卡死不动了（排查这个问题
// 花了好一阵，复现方式是用慢一点的 mock TTS + 多句朗读，前一两句正常，
// 后面突然再也不请求了）。
async function requestEpubTtsChunks(itemId, indexes) {
  try {
    const res = await fetch(`/api/epub/${itemId}/tts-chunk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // flags 和 texts 一一对应：服务端按每句 flag 的规则取 TTS 参数（音色、语言），没有 flag 的用默认
      body: JSON.stringify({ texts: indexes.map((i) => epubTtsSentences[i].text), flags: indexes.map((i) => epubTtsSentences[i].flag || '') }),
    })
    const data = await res.json()
    for (const chunk of data.chunks || []) {
      const i = indexes[chunk.index]
      if (epubTtsSentences[i]) { epubTtsSentences[i].chunk = chunk; epubTtsSentences[i].chunkPromise = null }
    }
  } catch (error) {
    for (const i of indexes) {
      if (epubTtsSentences[i]) { epubTtsSentences[i].chunk = { error: error.message }; epubTtsSentences[i].chunkPromise = null }
    }
  }
}

// 紧急认领一批句子：自己占坑位、自己发、自己释放，一条龙不假手旁人。用在
// "这句现在就要播，还没人认领过"的场景（典型是朗读开口的第一句，此时预加载
// 泵才刚起步）——不用等泵攒批次的节奏，立刻单独发出去。
function claimEpubTtsBatch(indexes) {
  const itemId = epubTtsItemId()
  if (!itemId) return null
  const promise = (async () => {
    await epubTtsAcquireSlot()
    try {
      await requestEpubTtsChunks(itemId, indexes)
    } finally {
      epubTtsReleaseSlot()
    }
  })()
  for (const i of indexes) epubTtsSentences[i].chunkPromise = promise
  return promise
}

// 主播放循环播到某句之前调用：这句如果已经有 chunk/chunkPromise（预加载泵
// 已经在处理或处理完了）就只是等；谁都没碰过的话（泵还没追上来，或者是
// 一开始播放的第一句——此时泵才刚起步，ramp 还在 1），立刻单独发一个只有
// 它自己的请求，不用排在泵攒的批次后面干等，不然开口第一句就要等一轮
// 攒批次逻辑跑完才有声音。
// 之前这里 need 为空就直接 return，不等已经存在的 chunkPromise——如果那个
// chunkPromise 还没 resolve，entry.chunk 这时候还是 undefined，播放循环会
// 把"还没返回"误判成"失败"直接跳过。这里改成不管 need 是不是空，最后都老实
// 等一遍所有相关的 chunkPromise。
async function ensureEpubTtsChunks(indexes) {
  const unique = [...new Set(indexes)].filter((i) => epubTtsSentences[i] && epubTtsSpeaks(epubTtsSentences[i]))
  const need = unique.filter((i) => !epubTtsSentences[i].chunk && !epubTtsSentences[i].chunkPromise)
  if (need.length) claimEpubTtsBatch(need)
  await Promise.all(unique.map((i) => epubTtsSentences[i].chunkPromise).filter(Boolean))
}

// 预加载泵：从 startIndex 往后一直攒批次往外发，直到追上这一章末尾、或者
// 朗读被停掉/换了目标。批次句数从 1 开始逐批递增，封顶 epubTtsBatchMaxSentences
// （对应"第一句单独发，后面批量变大"），同时不能超过 epubTtsBatchMaxChars
// 这个累计字符数上限——装不下的句子留给下一批，不会丢。每构建一批之前都要
// 先抢到一个并发坑位，坑位占满时这里会卡住等，天然限制了"最多往前预读多远"，
// 不会无限制地把一整章都排进请求队列。
async function runEpubTtsPrefetchPump(startIndex) {
  const token = epubTtsPrefetchToken
  let cursor = startIndex
  let batchSeq = 0
  while (epubTtsPlaying && token === epubTtsPrefetchToken) {
    while (epubTtsSentences[cursor] && (!epubTtsSpeaks(epubTtsSentences[cursor]) || epubTtsSentences[cursor].chunk || epubTtsSentences[cursor].chunkPromise)) cursor++
    if (!epubTtsSentences[cursor]) { prefetchNextSectionTts(token).catch(() => {}); return } // 本章都排上了：提前生成下一章开头几句
    await epubTtsAcquireSlot()
    if (!epubTtsPlaying || token !== epubTtsPrefetchToken) { epubTtsReleaseSlot(); return }
    // 拿到坑位这段等待期间，cursor 指向的句子可能已经被主循环的
    // ensureEpubTtsChunks 抢先认领了（比如用户手速很快追上来），重新跳过。
    while (epubTtsSentences[cursor] && (!epubTtsSpeaks(epubTtsSentences[cursor]) || epubTtsSentences[cursor].chunk || epubTtsSentences[cursor].chunkPromise)) cursor++
    if (!epubTtsSentences[cursor]) { epubTtsReleaseSlot(); prefetchNextSectionTts(token).catch(() => {}); return }
    batchSeq++
    const targetCount = Math.min(batchSeq, epubTtsMaxBatchSentences())
    const maxChars = epubTtsBatchMaxChars()
    const batch = []
    let total = 0
    while (epubTtsSentences[cursor] && batch.length < targetCount) {
      if (!epubTtsSpeaks(epubTtsSentences[cursor])) { cursor++; continue }   // 不在朗读范围内的句子不请求音频
      const text = epubTtsSentences[cursor].text
      if (batch.length && total + text.length > maxChars) break // 装不下了，留给下一批
      batch.push(cursor)
      total += text.length
      cursor++
    }
    const itemId = epubTtsItemId()
    if (!itemId) { epubTtsReleaseSlot(); return }
    // 坑位是泵自己在循环开头占的（上面那次 epubTtsAcquireSlot），这里只用
    // 不占坑位的 requestEpubTtsChunks，结束后自己 release——不能再调用
    // claimEpubTtsBatch/会内部占坑位的版本，否则又是同一批坑位被占两次、
    // 只释放一次的老问题。
    const promise = requestEpubTtsChunks(itemId, batch).finally(() => epubTtsReleaseSlot())
    for (const i of batch) epubTtsSentences[i].chunkPromise = promise
    // 不等这批结束就继续攒下一批（下一轮循环开头的 epubTtsAcquireSlot 会在坑位
    // 占满时自然卡住，不会无限制地往前冲）。
  }
}

// 有 subtitle 时间戳就按时间戳估，没有就退化成 currentTime/duration——
// 两种都只到句子维度的"大致位置"，不追求逐字对齐。
function computeEpubTtsRatio(subtitle, currentTime, duration) {
  if (!duration) return 0
  if (Array.isArray(subtitle) && subtitle.length) {
    const total = subtitle[subtitle.length - 1]?.end_s || duration
    return Math.max(0, Math.min(1, currentTime / total))
  }
  return Math.max(0, Math.min(1, currentTime / duration))
}

// 翻页沿用 enterEpubImmersive 里 goPage 的那几行逻辑（那是个闭包，这里独立复制一份，
// 因为朗读要跨章节续播，不能依赖沉浸条自己的闭包状态）。
function epubTtsAdvancePage(delta) {
  const next = mediaPageIndex + delta
  if (next >= 0 && next <= mediaPageCount - 1) { setMediaPage(next); return true }
  return false
}

// 只要求句子的起始位置翻到当前页可见，不要求整句都在一页内——长句子本来就可能
// 跨栏（CSS 分栏和按标点分句是两套互不知道对方的机制，句子跨栏是常态不是例外）。
// 跨栏时后半截自然溢到下一栏，边读边翻页，和纸质书翻到一半继续读是一回事；
// 之前要求整句都可见的话，跨栏句子永远凑不齐条件，会把页面滚到不该停的地方。
function ensureEpubTtsSentenceVisible(element, content) {
  let guard = 0
  while (guard++ < mediaPageCount + 1) {
    const rect = content.getBoundingClientRect()
    const er = element.getBoundingClientRect()
    const right = rect.left + content.clientWidth
    // 句子横跨两栏时，外接矩形的 left 在上一栏、right 在这一栏：只要和当前这一栏有交集就算看得见。
    // 原来只比 left，从「上一栏开头、延伸到这一栏」的句子起读（比如翻页后在新页顶部点朗读）会被当成
    // 「还没翻到」，一路翻到最后一页。句子整个在当前栏之前时要往回翻，不能只会往前翻。
    if (er.right > rect.left + 1 && er.left < right - 1) return
    if (!epubTtsAdvancePage(er.left >= right - 1 ? 1 : -1)) return
  }
}

async function playEpubTtsFrom(startIndex, content) {
  // 每次起播换一个令牌：stop 后紧接着 start（比如切朗读范围时重新起播）时，旧循环还停在某个 await 上，
  // 醒来看到 epubTtsPlaying 又是 true 会继续跑，变成两个循环同时读。令牌对不上就必须退出。
  const runToken = ++epubTtsRunToken
  epubTtsPlaying = true
  epubTtsToggleBtn?.classList.add('active')
  // 开口第一句必须先占到坑位，再起预加载泵——泵自己也会抢一次坑位占着排队。
  // 如果反过来先起泵，泵的 epubTtsAcquireSlot() 会在主循环走到下面的
  // await ensureEpubTtsChunks 之前，靠微任务调度的时间差把唯一的坑位抢走
  // 去发它自己第一批（覆盖 startIndex+1）的请求，开口第一句反而要排到
  // 这批后面——实测确认过：并发=1 时请求日志里"第二句"先于"第一句"发出，
  // 朗读启动明显变慢，不是网络时序巧合，是这里调用顺序决定的。
  const firstClaim = ensureEpubTtsChunks([startIndex])
  runEpubTtsPrefetchPump(startIndex).catch(() => {})
  let index = startIndex
  while (epubTtsPlaying && runToken === epubTtsRunToken) {
    if (!epubTtsSentences[index]) {
      // 本节读完了，接到下一章继续——不能直接 stop，交给 renderMediaHtml 续播（跳过「图片集」）
      if (epubTtsAdvance()) return
      break
    }
    if (!epubTtsSpeaks(epubTtsSentences[index])) { index++; continue }   // 不在朗读范围内：页面照常显示，只是不读
    epubTtsCurrentIndex = index
    await (index === startIndex ? firstClaim : ensureEpubTtsChunks([index]))
    if (!epubTtsPlaying || runToken !== epubTtsRunToken) return
    const entry = epubTtsSentences[index]
    const chunk = entry.chunk
    if (!chunk || chunk.error || chunk.skipped) { index++; continue }   // 单句失败、或没有可读内容（分隔线/省略号）不中断整体朗读，跳过
    clearEpubTtsHighlight()
    for (const el of entry.elements) el.classList.add('epub-tts-current')
    setEpubTtsProgress(entry, 0)
    ensureEpubTtsSentenceVisible(entry.element, content)
    const audio = new Audio(epubTtsAudioUrl(chunk.url))
    applyEpubTtsRate(audio)
    applyEpubTtsVolume(audio)
    epubTtsCurrentAudio = audio
    audio.addEventListener('timeupdate', () => {
      const ratio = computeEpubTtsRatio(chunk.subtitle, audio.currentTime, audio.duration)
      setEpubTtsProgress(entry, ratio)
    })
    const ended = new Promise((resolve) => {
      audio.addEventListener('ended', resolve, { once: true })
      audio.addEventListener('error', resolve, { once: true })
    })
    // 漏了这行会直接卡死：Audio 对象造出来、事件也挂了，但从没真的开始播，
    // ended 永远不触发，--tts-progress 就定在刚设的初始值上不会再动。
    audio.play().catch(() => {})
    await ended
    if (!epubTtsPlaying || runToken !== epubTtsRunToken || epubTtsCurrentAudio !== audio) return   // 被打断（暂停/切章/退出/重新起播）
    index++
  }
  stopEpubTts()
}

function toggleEpubTts(btn, content) {
  const wasPlaying = epubTtsPlaying
  epubTtsToggleBtn = btn
  stopEpubTts() // 不管之前是连续朗读还是读选中文本，先停干净，不会叠两路音频
  if (wasPlaying) { epubTtsAutoResume = false; return } // 原本在读 = 这次点击是暂停
  const startIndex = findEpubTtsStartIndex(content)
  if (startIndex < 0) return
  playEpubTtsFrom(startIndex, content).catch(() => {})
}

// 读选中文本：和"朗读"是两件事——这里只管读用户划选的这一段，读完就停，
// 不接着往下翻页/跳章，也不需要句子级别的高亮（选区本身已经是浏览器原生高亮）。
// 复用同一套 epubTtsCurrentAudio/stopEpubTts，这样退出沉浸、点常规朗读按钮
// 都能正确把这路播放也停掉，不会撞车。
async function playSelectedText(btn) {
  const text = String(window.getSelection?.() || '').trim()
  // 选中的文字属于哪个 flag：看选区起点所在句子的 data-tts-flag（没有 = 默认音色）
  const anchor = window.getSelection?.()?.anchorNode
  const selectionFlag = (anchor?.nodeType === 1 ? anchor : anchor?.parentElement)?.closest?.('[data-tts-flag]')?.dataset?.ttsFlag || ''
  epubTtsSelectionBtn = btn
  stopEpubTts()
  if (!text) return
  const itemId = epubTtsItemId()
  if (!itemId) return
  btn.classList.add('active')
  let audio = null
  try {
    const res = await fetch(`/api/epub/${itemId}/tts-chunk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: [text], flags: [selectionFlag] }),
    })
    const data = await res.json()
    const chunk = data.chunks?.[0]
    if (!chunk || chunk.error || chunk.skipped) return
    audio = new Audio(epubTtsAudioUrl(chunk.url))
    applyEpubTtsRate(audio)
    applyEpubTtsVolume(audio)
    epubTtsCurrentAudio = audio
    const ended = new Promise((resolve) => {
      audio.addEventListener('ended', resolve, { once: true })
      audio.addEventListener('error', resolve, { once: true })
    })
    // 又漏了这行：自测直接用 Playwright 真实点击跑了一遍才抓出来——
    // 跟 playEpubTtsFrom 里那次一模一样的坑，Audio 对象造出来、事件也挂了，
    // 但从没真的开始播，ended 永远不触发，按钮的 active 状态会卡死。
    audio.play().catch(() => {})
    await ended
  } catch {
    // 网络错误之类的安静失败就行，不用弹窗打断阅读
  } finally {
    btn.classList.remove('active')
    if (epubTtsCurrentAudio === audio) epubTtsCurrentAudio = null
  }
}

function enterEpubImmersive({ remember = false } = {}) {
  if (epubImmersive) { exitEpubImmersive({ remember }); return }
  const content = els.mediaReaderContent
  if (!content.querySelector('.media-html-pages')) return
  if (remember) saveImmersivePref('html', true)

  const bar = document.createElement('div')
  bar.className = 'epub-bar'
  const mk = (cls, text, title) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `stream-icon-button ${cls}`
    b.textContent = text
    b.title = title
    return b
  }
  const back = mk('epub-back', '返回', '退出沉浸并返回')
  const prevCh = mk('epub-chapter-prev', '上章', '上一章')
  const prevPg = mk('epub-page-prev', '上页', '上一页')
  const info = document.createElement('span')
  info.className = 'epub-page-info'
  const nextPg = mk('epub-page-next', '下页', '下一页')
  const nextCh = mk('epub-chapter-next', '下章', '下一章')
  const toc = makeImmersiveToc()
  const widthBtn = mk('epub-width', '宽度', '调整阅读宽度')
  const ttsBtn = mk('epub-tts-toggle', '朗读', epubTtsConfigured() ? '从当前页开始朗读' : '未配置 TTS 服务地址，去配置页填 apiBase')
  ttsBtn.disabled = !epubTtsConfigured()
  const selectionBtn = mk('epub-tts-selection', '读选中', epubTtsConfigured() ? '朗读当前选中的文字' : '未配置 TTS 服务地址，去配置页填 apiBase')
  selectionBtn.disabled = !epubTtsConfigured()
  const rateSelect = document.createElement('select')
  rateSelect.className = 'stream-rate-select epub-tts-rate'
  rateSelect.title = '朗读倍速'
  for (const rate of mediaPlaybackRates) {
    const option = document.createElement('option')
    option.value = String(rate)
    option.textContent = `${rate}x`
    rateSelect.append(option)
  }
  rateSelect.value = String(epubTtsRate)
  rateSelect.addEventListener('change', () => {
    epubTtsRate = normalizePlaybackRate(rateSelect.value)
    localStorage.setItem(EPUB_TTS_RATE_KEY, String(epubTtsRate))
    // 正在读的这句立刻变速，不用等下一句
    if (epubTtsCurrentAudio) applyEpubTtsRate(epubTtsCurrentAudio)
    rateSelect.blur()
  })
  // 滑块：50%~300%，步长 10；>100% 为软件放大
  const volumeWrap = document.createElement('label')
  volumeWrap.className = 'epub-tts-volume-wrap'
  volumeWrap.title = '朗读音量（超过 100% 为软件放大，过大可能失真）'
  const volumeText = document.createElement('span')
  const volumeSlider = document.createElement('input')
  volumeSlider.type = 'range'
  volumeSlider.className = 'epub-tts-volume'
  volumeSlider.min = String(EPUB_TTS_VOLUME_MIN)
  volumeSlider.max = String(EPUB_TTS_VOLUME_MAX)
  volumeSlider.step = '10'
  const showVolume = () => {
    volumeSlider.value = String(epubTtsVolume)
    volumeText.textContent = `音量 ${epubTtsVolume}%`
  }
  showVolume()
  volumeSlider.addEventListener('input', () => {
    epubTtsVolume = normalizeEpubTtsVolume(volumeSlider.value)
    localStorage.setItem(EPUB_TTS_VOLUME_KEY, String(epubTtsVolume))
    volumeText.textContent = `音量 ${epubTtsVolume}%`
    if (epubTtsCurrentAudio) applyEpubTtsVolume(epubTtsCurrentAudio)   // 拖动时当前这句实时变化
  })
  volumeSlider.addEventListener('change', () => volumeSlider.blur())
  volumeWrap.append(volumeText, volumeSlider)
  // 朗读范围：只有这一章里有带 flag 的句子（配置了「朗读 flag 规则」且命中）才显示
  const flagSelect = document.createElement('select')
  flagSelect.className = 'stream-rate-select epub-tts-flag'
  flagSelect.title = '朗读范围：页面照常显示全部内容，只朗读选中的部分'
  const syncFlagSelect = () => {
    const flags = epubTtsSectionFlags()
    flagSelect.hidden = !flags.length
    flagSelect.replaceChildren(...[['all', '朗读：全部'], ...flags.map((flag) => [flag, `朗读：${flag}`])].map(([value, text]) => {
      const option = document.createElement('option')
      option.value = value
      option.textContent = text
      return option
    }))
    if (epubTtsFlagMode !== 'all' && !flags.includes(epubTtsFlagMode)) epubTtsFlagMode = 'all'
    flagSelect.value = epubTtsFlagMode
  }
  epubTtsFlagSelectSync = syncFlagSelect
  syncFlagSelect()
  flagSelect.addEventListener('change', () => {
    epubTtsFlagMode = flagSelect.value
    const key = epubTtsFlagKey()
    if (key) {
      if (epubTtsFlagMode === 'all') localStorage.removeItem(key)
      else localStorage.setItem(key, epubTtsFlagMode)
    }
    flagSelect.blur()
    // 正在读的话立刻按新范围从当前这句往后读，不用手动停了再开
    if (epubTtsPlaying) {
      const from = epubTtsCurrentIndex
      stopEpubTts()
      const next = epubTtsSentences.findIndex((entry, i) => i >= from && entry && epubTtsSpeaks(entry))
      if (next >= 0) playEpubTtsFrom(next, els.mediaReaderContent).catch(() => {})
    }
  })
  // 「更多」：不常调的朗读设置（句尾留白）+ 详情。样式复用图集沉浸条的「更多」
  const moreWrap = document.createElement('div')
  moreWrap.className = 'gallery-more epub-more'
  const moreBtn = mk('epub-more-btn', '更多 ▾', '更多')
  const moreMenu = document.createElement('div')
  moreMenu.className = 'gallery-more-menu'
  moreMenu.hidden = true
  const ttsGroup = document.createElement('div')
  ttsGroup.className = 'gallery-more-group'
  const ttsTitle = document.createElement('span')
  ttsTitle.className = 'gallery-more-title'
  ttsTitle.textContent = '朗读'
  const tailWrap = document.createElement('label')
  tailWrap.className = 'gallery-speed epub-tts-tail'
  tailWrap.title = '每句末尾补的静音。倍速朗读时句尾最后几个字被吞掉就调大；嫌句子之间停顿太长就调小（0 = 不补）。从下一句开始生效'
  const tailName = document.createElement('span')
  tailName.textContent = '句尾留白'
  const tailSlider = document.createElement('input')
  tailSlider.type = 'range'
  tailSlider.className = 'epub-tts-tail-input'
  tailSlider.min = '0'
  tailSlider.max = String(EPUB_TTS_TAIL_MAX)
  tailSlider.step = '50'
  tailSlider.value = String(epubTtsTailPad)
  const tailVal = document.createElement('span')
  tailVal.className = 'gallery-speed-val'
  tailVal.textContent = `${epubTtsTailPad}ms`
  tailSlider.addEventListener('input', () => {
    epubTtsTailPad = normalizeEpubTtsTail(tailSlider.value)
    localStorage.setItem(EPUB_TTS_TAIL_KEY, String(epubTtsTailPad))
    tailVal.textContent = `${epubTtsTailPad}ms`
  })
  tailSlider.addEventListener('change', () => tailSlider.blur())
  tailWrap.append(tailName, tailSlider, tailVal)
  // 不常用的控件收进「更多」，控制条只留阅读时一直要用的（上章/下章、目录、朗读…）。
  // 翻页靠点屏幕左右两侧 / ←→ 键 / 鼠标侧键，退出有 Esc，所以这几个按钮收进来不影响日常操作
  const rateWrap = document.createElement('label')
  rateWrap.className = 'gallery-speed epub-tts-rate-wrap'
  const rateName = document.createElement('span')
  rateName.textContent = '倍速'
  rateWrap.append(rateName, rateSelect)
  // 无文字章停留：整章没有文字时停几秒再翻到下一章（0 = 直接翻）
  const dwellWrap = document.createElement('label')
  dwellWrap.className = 'gallery-speed epub-tts-dwell'
  dwellWrap.title = '连续朗读遇到整章没有文字（插画页 / 扉页）时，停留几秒让你看一眼，再自动翻到下一章继续读。0 = 不停留'
  const dwellName = document.createElement('span')
  dwellName.textContent = '无文字章停留'
  const dwellSlider = document.createElement('input')
  dwellSlider.type = 'range'
  dwellSlider.className = 'epub-tts-dwell-input'
  dwellSlider.min = '0'
  dwellSlider.max = String(EPUB_TTS_EMPTY_DWELL_MAX)
  dwellSlider.step = '0.5'
  dwellSlider.value = String(epubTtsEmptyDwell)
  const dwellVal = document.createElement('span')
  dwellVal.className = 'gallery-speed-val'
  dwellVal.textContent = `${epubTtsEmptyDwell}s`
  dwellSlider.addEventListener('input', () => {
    epubTtsEmptyDwell = normalizeEpubTtsEmptyDwell(dwellSlider.value)
    localStorage.setItem(EPUB_TTS_EMPTY_DWELL_KEY, String(epubTtsEmptyDwell))
    dwellVal.textContent = `${epubTtsEmptyDwell}s`
  })
  dwellSlider.addEventListener('change', () => dwellSlider.blur())
  dwellWrap.append(dwellName, dwellSlider, dwellVal)
  ttsGroup.append(ttsTitle, rateWrap, volumeWrap, tailWrap, dwellWrap)
  const navGroup = document.createElement('div')
  navGroup.className = 'gallery-more-group'
  const navTitle = document.createElement('span')
  navTitle.className = 'gallery-more-title'
  navTitle.textContent = '导航'
  const navRow = document.createElement('div')
  navRow.className = 'epub-more-row'
  const exitBtn = mk('epub-exit', '退出', '退出沉浸（Esc）')
  prevPg.title = '上一页（←，或点屏幕左侧）'
  nextPg.title = '下一页（→，或点屏幕右侧）'
  navRow.append(back, prevPg, nextPg, exitBtn)
  navGroup.append(navTitle, navRow)
  const detailBtn = mk('epub-detail-btn', '详情', '标题、标签等详情；标签可点击搜索')
  moreMenu.append(navGroup, ttsGroup, detailBtn)
  moreWrap.append(moreBtn, moreMenu)
  moreBtn.addEventListener('click', (event) => { event.stopPropagation(); moreMenu.hidden = !moreMenu.hidden })
  detailBtn.addEventListener('click', (event) => { event.stopPropagation(); moreMenu.hidden = true; toggleMediaDetail() })
  const closeMore = (event) => { if (!moreMenu.hidden && !moreWrap.contains(event.target)) moreMenu.hidden = true }
  document.addEventListener('click', closeMore)
  // 全书进度条：单独一行放在控制条最上面。刻度是章节分界；拖动时只预览，松手才跳
  const book = document.createElement('div')
  book.className = 'epub-book-progress'
  const bookTrack = document.createElement('div')
  bookTrack.className = 'epub-book-track'
  const bookTicks = document.createElement('div')
  bookTicks.className = 'epub-book-ticks'
  const bookSlider = document.createElement('input')
  bookSlider.type = 'range'
  bookSlider.className = 'epub-book-slider'
  bookSlider.min = '0'
  bookSlider.max = '1000'
  bookSlider.step = '1'
  bookSlider.title = '全书进度（按字数估算）：拖动预览，松手跳转'
  const bookLabel = document.createElement('span')
  bookLabel.className = 'epub-book-label'
  bookTrack.append(bookTicks, bookSlider)
  book.append(bookTrack, bookLabel)
  let bookDragging = false
  let bookTickSignature = ''
  const percent = (value) => `${Math.round(value * 1000) / 10}%`
  const syncBook = () => {
    const layout = epubBookLayout()
    const position = epubBookPosition()
    book.hidden = !layout || position === null
    if (book.hidden) return
    const signature = layout.spans.map((entry) => entry.start).join(',')
    if (signature !== bookTickSignature) {
      bookTickSignature = signature
      bookTicks.replaceChildren(...layout.spans.filter((entry) => entry.size > 0 && entry.start > 0).map((entry) => {
        const tick = document.createElement('i')
        tick.style.left = `${entry.start * 100}%`
        return tick
      }))
    }
    if (bookDragging) return
    bookSlider.value = String(Math.round(position * 1000))
    bookLabel.textContent = `全书 ${percent(position)}`
    bookLabel.title = ''
  }
  bookSlider.addEventListener('input', () => {
    bookDragging = true
    const position = Number(bookSlider.value) / 1000
    const target = epubBookTarget(position)
    if (!target) return
    bookLabel.textContent = `→ ${target.section.title || ''} · 本章 ${percent(target.ratio)} · 全书 ${percent(position)}`
    bookLabel.title = bookLabel.textContent
  })
  bookSlider.addEventListener('change', () => {
    bookDragging = false
    jumpToEpubBookPosition(Number(bookSlider.value) / 1000)
    bookSlider.blur()
  })
  epubBookSliderSync = syncBook
  // 朗读状态提示（比如「本章没有文字，3 秒后继续」）：平时隐藏
  const ttsStatus = document.createElement('span')
  ttsStatus.className = 'epub-tts-status'
  ttsStatus.hidden = true
  epubTtsStatusSync = (text) => {
    ttsStatus.textContent = text
    ttsStatus.hidden = !text
  }
  bar.append(book, prevCh, info, nextCh, toc, widthBtn, ttsBtn, ttsStatus, selectionBtn, flagSelect, moreWrap)
  els.app.append(bar)

  const syncInfo = () => {
    // 原来只有页码，看不出在读哪一章；和图集沉浸条对齐
    const chapterTitle = currentMediaReader?.section?.title || currentMediaReader?.unit?.title || ''
    // 章名和页码分开：章名太长时只截章名（超出显示「…」，悬停看全名），页码始终完整
    const titleEl = document.createElement('span')
    titleEl.className = 'epub-page-title'
    titleEl.textContent = chapterTitle
    const pageEl = document.createElement('span')
    pageEl.className = 'epub-page-num'
    pageEl.textContent = `${chapterTitle ? ' · ' : ''}${mediaPageIndex + 1} / ${mediaPageCount}`
    info.replaceChildren(...(chapterTitle ? [titleEl] : []), pageEl)
    info.title = chapterTitle
    prevCh.disabled = !mediaStepTarget('prev')
    nextCh.disabled = !mediaStepTarget('next')
    prevPg.disabled = mediaPageIndex <= 0 && !mediaStepTarget('prev')
    nextPg.disabled = mediaPageIndex >= mediaPageCount - 1 && !mediaStepTarget('next')
    syncImmersiveToc(toc)
    epubBookSliderSync?.()
  }
  epubImmersiveSync = syncInfo

  // —— 贴边唤出，和视频同一套手感 ——
  const EDGE = 72
  const HIDE_DELAY = 2400
  let timer = null
  // 目录下拉展开时焦点在 select 上，这时收起控制条会直接把下拉关掉
  const held = () => widthAdjustCleanup || bar.matches(':hover')
    || document.activeElement?.tagName === 'SELECT'
  const setVisible = (v) => els.app.classList.toggle('stream-chrome-visible', v)
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { if (held()) { schedule(); return } setVisible(false) }, HIDE_DELAY)
  }
  const reveal = () => { setVisible(true); schedule() }
  const onPointerMove = (event) => {
    if (event.clientY <= EDGE || event.clientY >= window.innerHeight - EDGE) reveal()
  }
  document.addEventListener('mousemove', onPointerMove)

  // —— 左右点击翻页 ——
  // epub 正文是可选中的，不能用裸 click：想选一段话时按下拖动会被当成翻页。
  // 只认「位移小 + 没有选区 + 没点在链接上」的点击。
  let downAt = null
  // 只认主键（左键/触摸/笔）。侧键（后退 3/前进 4）、中键、右键按下时浏览器也会
  // 派发 pointerdown/pointerup，不过滤的话它们会被当成"在光标当前位置点了一下"：
  // 侧键翻页（全局 mousedown 路由）之后 onUp 又按光标位置再翻一次，一下就跳好几页
  // 甚至互相抵消。
  const onDown = (event) => {
    if (event.button !== 0) return
    if (widthAdjustCleanup) return
    downAt = { x: event.clientX, y: event.clientY }
  }
  // 翻页逻辑已经挪到模块级的 goPage() 了（这样鼠标后退/前进键能复用），
  // 这里不再重复定义，直接用那个。
  const onUp = (event) => {
    if (event.button !== 0) return
    const start = downAt
    downAt = null
    if (!start || widthAdjustCleanup) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return
    if (String(window.getSelection?.() || '').length > 0) return
    if (event.target?.closest?.('a[href], button, select, input')) return
    const rect = content.getBoundingClientRect()
    // 滚动条那条在 rect 里、不在 clientWidth/clientHeight 里。
    // 用 rect.width 算比例的话，点滚动条 ratio≈0.99 会被当成"下一页"。
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (x >= content.clientWidth || y >= content.clientHeight) return
    const ratio = x / Math.max(1, content.clientWidth)
    if (ratio < 0.3) goPage(-1)
    else if (ratio > 0.7) goPage(1)
    else if (els.app.classList.contains('stream-chrome-visible')) setVisible(false)
    else reveal()
    setTimeout(syncInfo, 350)
  }
  content.addEventListener('pointerdown', onDown)
  content.addEventListener('pointerup', onUp)

  const onKey = (event) => {
    if (widthAdjustCleanup) return
    if (event.key === 'Escape') { event.preventDefault(); exitEpubImmersive({ remember: true }) }
    else if (event.key === 'ArrowLeft') { goPage(-1); setTimeout(syncInfo, 350) }
    else if (event.key === 'ArrowRight') { goPage(1); setTimeout(syncInfo, 350) }
  }
  document.addEventListener('keydown', onKey)

  // 「返回」是读完了要走，不是「不想要沉浸」，所以不改偏好
  back.addEventListener('click', () => { exitEpubImmersive(); els.mediaReaderBack?.click() })
  exitBtn.addEventListener('click', () => exitEpubImmersive({ remember: true }))
  prevCh.addEventListener('click', () => { mediaStepTarget('prev')?.() })
  nextCh.addEventListener('click', () => { mediaStepTarget('next')?.() })
  prevPg.addEventListener('click', () => { goPage(-1); setTimeout(syncInfo, 350) })
  nextPg.addEventListener('click', () => { goPage(1); setTimeout(syncInfo, 350) })
  widthBtn.addEventListener('click', () => { setVisible(true); clearTimeout(timer); toggleWidthAdjust() })
  ttsBtn.addEventListener('click', () => toggleEpubTts(ttsBtn, content))
  selectionBtn.addEventListener('click', () => playSelectedText(selectionBtn).catch(() => {}))
  bar.addEventListener('click', (event) => event.stopPropagation())

  els.mediaViewerView.classList.add('stream-page-fullscreen')
  els.app.classList.add('stream-immersive')
  els.mediaImmersive?.classList.add('active')
  els.mediaImmersive?.blur()
  // 容器尺寸变了（头部被隐藏），必须重排，否则页宽还是旧的
  requestAnimationFrame(() => {
    const keep = mediaPageAnchor()
    layoutMediaPages({ anchor: keep })
    syncInfo()
    reveal()
  })

  epubImmersive = () => {
    epubBookSliderSync = null
    epubTtsStatusSync = null
    epubTtsAutoResume = false
    stopEpubTts()
    clearTimeout(timer)
    document.removeEventListener('mousemove', onPointerMove)
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('click', closeMore)
    content.removeEventListener('pointerdown', onDown)
    content.removeEventListener('pointerup', onUp)
    bar.remove()
    exitWidthAdjust({ apply: false })
    els.mediaViewerView.classList.remove('stream-page-fullscreen')
    els.app.classList.remove('stream-immersive', 'stream-chrome-visible')
    els.mediaImmersive?.classList.remove('active')
    requestAnimationFrame(() => {
      const keep = mediaPageAnchor()
      layoutMediaPages({ anchor: keep })
    })
  }
}

// 看图沉浸：正常滚动看图，点右侧下一章、点左侧上一章，其余 chrome 收进去。
// 媒体库图集（新模式）和图片浏览 tab（老模式）共用同一套。
// 和 epub 沉浸的区别：这里不分页，所以没有上页/下页/页码，左右点击直接切章。
let galleryImmersive = null
let galleryImmersiveSync = null
let galleryImmersiveView = ''
let galleryImmersiveKind = ''

function exitGalleryImmersive({ remember = false } = {}) {
  if (!galleryImmersive) return
  if (remember) saveImmersivePref(galleryImmersiveKind, false)
  const finish = galleryImmersive
  galleryImmersive = null
  galleryImmersiveSync = null
  galleryImmersiveView = ''
  galleryImmersiveKind = ''
  galleryImmersiveJumpOnce = null
  finish()
}

function exitReaderImmersive() {
  exitEpubImmersive()
  exitGalleryImmersive()
}

// 切章是异步重渲染的，渲染完要把控制条上的章节信息和按钮状态补一刀
function syncGalleryImmersive() {
  galleryImmersiveSync?.()
}

function enterGalleryImmersive({ view, content, toggle, chapter, kind = '', remember = false }) {
  if (galleryImmersive) { exitGalleryImmersive({ remember }); return }
  if (!content?.querySelector('img')) return
  if (remember) saveImmersivePref(kind, true)

  const bar = document.createElement('div')
  bar.className = 'epub-bar gallery-bar'
  const mk = (cls, text, title) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `stream-icon-button ${cls}`
    b.textContent = text
    b.title = title
    return b
  }
  const back = mk('gallery-back', '返回', '退出沉浸并返回')
  const prevCh = mk('gallery-chapter-prev', '上章', '上一章')
  const info = document.createElement('span')
  info.className = 'epub-page-info gallery-info'
  const nextCh = mk('gallery-chapter-next', '下章', '下一章')
  const toc = makeImmersiveToc()
  const widthBtn = mk('gallery-width', '宽度', '拖动调整图片宽度（Enter 确认，Esc 取消）')
  const exitBtn = mk('gallery-exit', '退出', '退出沉浸')

  // —— 长按滚动：右侧贴着滚动条的一对箭头 + 栏里的调速滑块 ——
  // 滚的是 content.scrollTop：.content 外壳是 overflow:hidden，真正滚的是内容容器自己。
  // 用 rAF 不用 setInterval——后者在不同刷新率下速度会飘，切到后台还会积压回调。
  const SPEED_KEY = 'copymanga.galleryScrollSpeed'
  // 分段模式：按住时每隔一段时间跳一次，而不是匀速推进。
  // 匀速滚动逼着眼睛一直做平滑追踪，这是按住比滚轮晕的主因；跳跃之间的静止期
  // 把"注视"还给眼睛，和滚轮一格一跳是同一个道理。
  const MODE_KEY = 'copymanga.galleryScrollMode'
  const STEP_RATIO_KEY = 'copymanga.galleryScrollStepRatio'
  const STEP_RATIO_MIN = 0.15
  const STEP_RATIO_MAX = 0.9
  const JUMP_MS = 180            // 单次跳跃的动画时长
  const MIN_PAUSE_MS = 160       // 两跳之间至少静止这么久，否则退化成连续滚动
  const SPEED_MIN = 100
  const SPEED_MAX = 3000
  const readSpeed = () => {
    const n = Number(localStorage.getItem(SPEED_KEY))
    // 默认从 600 降到 320：900px 视口下 600px/s 是 1.5 秒换一整屏，而且匀速不停，
    // 眼睛只能一直做平滑追踪，看久了会晕。想快的人拉滑块。
    return Number.isFinite(n) && n >= SPEED_MIN && n <= SPEED_MAX ? n : 320
  }
  let speed = readSpeed()
  const readMode = () => (localStorage.getItem(MODE_KEY) === 'step' ? 'step' : 'smooth')
  let mode = readMode()
  // 每跳的幅度原来是写死的 35%，有人觉得跳得太短——改成可调，
  // 范围不让跌破 15%（太碎跟连续滚动没区别）或超过 90%（重叠太少容易跟丢位置）。
  const readStepRatio = () => {
    const n = Number(localStorage.getItem(STEP_RATIO_KEY))
    return Number.isFinite(n) && n >= STEP_RATIO_MIN && n <= STEP_RATIO_MAX ? n : 0.35
  }
  let stepRatio = readStepRatio()

  const nav = document.createElement('div')
  nav.className = 'gallery-scroll-nav'
  const mkArrow = (d, text, title) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'gallery-scroll-arrow'
    b.textContent = text
    b.title = title
    b.dataset.dir = String(d)
    return b
  }
  const upBtn = mkArrow(-1, '▲', '按住向上滚')
  const downBtn = mkArrow(1, '▼', '按住向下滚')
  // 「自动」：等价于一直按住 ▼——走的就是按住的那套逻辑，用栏里设的模式 / 速度 / 分段比例，不另起一套
  const autoBtn = mkArrow(0, '⇊', '自动向下滚：等价于一直按住 ▼（模式、速度、分段比例用栏里的设置）。再点一次 / 滚轮 / 触摸 / 点箭头 / 滚到底都会停')
  autoBtn.classList.add('gallery-scroll-auto')
  autoBtn.setAttribute('aria-pressed', 'false')
  nav.append(upBtn, autoBtn, downBtn)
  els.app.append(nav)

  // 起步/收尾的加减速。没有这一段的话速度是从 0 直接阶跃到满速，
  // 画面不是"被拉动"而是"突然开始平移"，缺的就是加速度线索。
  const RAMP_UP_MS = 220
  const RAMP_DOWN_MS = 160

  let autoOn = false
  let raf = 0
  let lastTs = 0
  let scrollDir = 0
  let vel = 0        // 当前速度 px/s，带符号
  let pos = 0        // 自己累加的浮点位置

  const step = (ts) => {
    // 切后台回来第一帧的 dt 可能是几秒，不钳住会直接蹦到底
    const dt = lastTs ? Math.min(ts - lastTs, 100) : 16.7
    lastTs = ts

    const target = scrollDir * speed
    const rampMs = Math.abs(target) > Math.abs(vel) ? RAMP_UP_MS : RAMP_DOWN_MS
    const maxStep = speed * (dt / rampMs)
    vel += Math.max(-maxStep, Math.min(maxStep, target - vel))
    if (!scrollDir && Math.abs(vel) < 1) vel = 0

    // 位置必须自己用浮点累加。原来写的是 content.scrollTop += delta，而 scrollTop
    // 会取整，读-改-写每帧都吞掉小数：实测 100px/s 跑出 120px/s（+20%），
    // 帧间隔一抖还会在 1px/2px 之间跳，就是肉眼看到的顿挫。
    const max = Math.max(0, content.scrollHeight - content.clientHeight)
    pos = Math.max(0, Math.min(max, pos + vel * (dt / 1000)))
    content.scrollTop = pos
    if (autoOn && pos >= max - 1) { raf = 0; vel = 0; stopAuto(); return }   // 自动滚到底就停

    if (!scrollDir && vel === 0) { raf = 0; return }
    raf = requestAnimationFrame(step)
  }

  // —— 分段模式 ——
  let jumpFrom = 0
  let jumpTo = 0
  let jumpStart = 0
  let jumpTimer = null
  const easeOut = (t) => 1 - ((1 - t) ** 3)
  const jumpDistance = () => Math.max(40, content.clientHeight * stepRatio)

  let jumpMs = JUMP_MS   // 当前这一跳的动画时长：按住 / 点击 = JUMP_MS；自动每一次「按」间隔很短时会压短（见 autoTick）
  let pressMs = null     // 自动的这一次「按」用的跳跃动画时长（null = 不是自动按的）
  const stepJump = (ts) => {
    if (!jumpStart) jumpStart = ts
    const t = Math.min(1, (ts - jumpStart) / jumpMs)
    pos = jumpFrom + (jumpTo - jumpFrom) * easeOut(t)
    content.scrollTop = pos
    if (t < 1) { raf = requestAnimationFrame(stepJump); return }
    raf = 0
    if (scrollDir) scheduleJump()
  }

  function scheduleJump() {
    // 滑块在两种模式下含义一致：平均速度。间隔由"跳多远 / 多快"反推，
    // 但不能短于一次跳跃 + 最小静止，否则又变回连续滚动（分段模式因此有速度上限）。
    const interval = Math.max(JUMP_MS + MIN_PAUSE_MS, (jumpDistance() / speed) * 1000)
    jumpTimer = setTimeout(() => {
      jumpTimer = null
      if (scrollDir) beginJump()
    }, interval - JUMP_MS)
  }

  function beginJump() {
    const max = Math.max(0, content.scrollHeight - content.clientHeight)
    jumpFrom = content.scrollTop
    jumpTo = Math.max(0, Math.min(max, jumpFrom + scrollDir * jumpDistance()))
    if (jumpTo === jumpFrom) {           // 已经到头，别空转 rAF
      if (autoOn) { stopAuto(); return }   // 自动滚到底就停
      if (scrollDir) scheduleJump()
      return
    }
    // 速度很大时一跳的间隔很短，180ms 的渐变动画
    // 反而显得拖沓——跳过渐变直接到位，手感更接近滚轮快速滑动时的"唰"一下。
    jumpMs = pressMs ?? JUMP_MS
    if (jumpMs === 0 || speed >= SPEED_MAX) {   // 速度拉到最大 = 不要渐变直接到位：点 ▼ 和自动的每一下都一样
      pos = jumpTo
      content.scrollTop = pos
      if (scrollDir) scheduleJump()
      return
    }
    jumpStart = 0
    raf = requestAnimationFrame(stepJump)
  }

  // 鼠标后退/前进键（全局 mousedown 路由）专用：点一下跳一次，不是按住连续滚。
  // 复用分段模式的 beginJump/jumpDistance——不管当前 UI 上选的是"连续"还是
  // "分段"模式，这两个函数本来就不受模式开关门控，点按的语义本来就该是离散的
  // 一下一下跳，不该去复刻"连续"模式那种按住累加速度的手感（鼠标侧键也通常
  // 不会被长按）。借用 scrollDir 这个字段只是为了复用 beginJump 内部的方向判断，
  // 跳完立刻归零，不触发 scheduleJump 进入连续跳页。
  function jumpOnce(direction) {
    scrollDir = direction
    beginJump()
    scrollDir = 0
  }

  // 松手：只是把目标速度归零，让 step 自己减速收尾；分段模式下让当前这一跳走完
  const releaseScroll = () => {
    scrollDir = 0
    if (jumpTimer) { clearTimeout(jumpTimer); jumpTimer = null }
    nav.classList.remove('active')
  }
  // 硬停：退出沉浸模式时用。不能只 releaseScroll——减速那 160ms 里 rAF 还在跑，
  // 会去摸已经被移除的 content
  const stopScroll = () => {
    stopAuto({ release: false })
    scrollDir = 0
    vel = 0
    lastTs = 0
    if (jumpTimer) { clearTimeout(jumpTimer); jumpTimer = null }
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    nav.classList.remove('active')
  }
  // 开始「按住」：按钮按下和自动共用
  const beginHold = (d) => {
    scrollDir = d
    lastTs = 0
    pos = content.scrollTop     // 期间可能被滚轮/跳章改过，重新对齐
    nav.classList.add('active')
    if (mode === 'step') {
      // 立刻跳第一下，按下去要有即时反馈，不能先等一个间隔
      if (!raf && !jumpTimer) beginJump()
      return
    }
    if (!raf) raf = requestAnimationFrame(step)
  }
  const startScroll = (event, d) => {
    event.preventDefault()
    event.stopPropagation()
    // 必须捕获指针：否则按住后手一移出按钮就收不到 pointerup，会一直滚停不下来
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (autoOn) stopAuto({ release: false })   // 手动按住接管，不用先松开
    beginHold(d)
  }
  // 自动 = 一直按住 ▼，直到再点一次 / 滚轮 / 触摸 / 键盘翻页 / 点箭头 / 滚到底
  let autoTimer = 0
  function stopAuto({ release = true } = {}) {
    clearTimeout(autoTimer)
    autoTimer = 0
    if (!autoOn) return
    autoOn = false
    autoBtn.classList.remove('on')
    autoBtn.textContent = '⇊'
    autoBtn.setAttribute('aria-pressed', 'false')
    if (release) releaseScroll()
  }
  const startAuto = () => {
    if (content.scrollTop >= content.scrollHeight - content.clientHeight - 1) return
    autoOn = true
    autoBtn.classList.add('on')
    autoBtn.textContent = '■'
    autoBtn.setAttribute('aria-pressed', 'true')
    const rate = scrollAutoRate()
    if (mode === 'step' && rate !== 'max') { autoTick(); return }   // 分段：每隔 1/N 秒「点一下 ▼」
    beginHold(1)   // 连续 / 持续：一直按住 ▼（老办法，速度用「按住 ▼」的 px/秒滑块）
  }
  // 自动（分段）= 每隔 1/N 秒点一下 ▼：和点 ▼ 一样跳一次（距离 = 分段比例 × 屏高，动画 = 原来那一跳），模式 / 分段比例 / 速度这些老设置照旧只管 ▼ 自己；
  // 新的只有「多久点一次」。间隔比一跳的动画还短时，只把这一跳的动画压到间隔的 70%（< 40ms 直接到位），不设上限
  function autoTick() {
    autoTimer = 0
    if (!autoOn) return
    if (content.scrollTop >= content.scrollHeight - content.clientHeight - 1) { stopAuto(); return }
    const rate = scrollAutoRate()
    const interval = rate === 'max' ? 16 : 1000 / rate
    const ms = Math.min(JUMP_MS, interval * 0.7)
    pressMs = ms < 40 ? 0 : ms
    scrollDir = 1
    pos = content.scrollTop
    beginJump()
    scrollDir = 0
    pressMs = null
    if (autoOn) autoTimer = setTimeout(autoTick, interval)
  }
  autoBtn.addEventListener('click', (event) => { event.stopPropagation(); if (autoOn) stopAuto(); else startAuto() })
  const userStopsAuto = (event) => {
    if (!autoOn || nav.contains(event.target)) return
    if (event.type === 'keydown' && !['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(event.key)) return
    stopAuto()
  }
  for (const type of ['wheel', 'touchstart', 'keydown']) window.addEventListener(type, userStopsAuto, { passive: true, capture: true })
  for (const b of [upBtn, downBtn]) {
    const d = Number(b.dataset.dir)
    b.addEventListener('pointerdown', (event) => startScroll(event, d))
    b.addEventListener('pointerup', releaseScroll)
    // 移动端的滑动手势会把指针抢走，不处理 cancel 就会一直滚
    b.addEventListener('pointercancel', releaseScroll)
    b.addEventListener('lostpointercapture', releaseScroll)
  }
  nav.addEventListener('click', (event) => event.stopPropagation())

  // 自动淡出：长图阅读时一直有个块压在画面上。淡到还看得见，不是完全消失——
  // 全透明的话用户找不回来。
  let dimTimer = null
  const bumpNav = () => {
    nav.classList.remove('dim')
    clearTimeout(dimTimer)
    dimTimer = setTimeout(() => {
      if (!scrollDir && !nav.matches(':hover')) nav.classList.add('dim')
    }, 2500)
  }
  document.addEventListener('mousemove', bumpNav)

  // 用栏里现成的 mk()，样式和返回/上章/退出保持一致
  const modeBtn = mk('gallery-scroll-mode', '', '')
  const syncMode = () => {
    modeBtn.textContent = mode === 'step' ? '分段' : '连续'
    modeBtn.title = mode === 'step'
      ? `分段滚动：每次跳一屏的 ${Math.round(stepRatio * 100)}%，跳跃之间有静止，看久了不容易晕。点击切回连续`
      : '连续滚动：匀速推进。点击切换为分段'
    stepRatioWrap.hidden = mode !== 'step'
  }
  modeBtn.addEventListener('click', (event) => {
    event.stopPropagation()
    stopScroll()                       // 切模式前先把当前这轮收干净
    mode = mode === 'step' ? 'smooth' : 'step'
    syncMode()
    try { localStorage.setItem(MODE_KEY, mode) } catch { /* 存不下就只在本次生效 */ }
  })

  const speedWrap = document.createElement('label')
  speedWrap.className = 'gallery-speed'
  speedWrap.title = '长按箭头时的滚动速度（分段模式下是平均速度：每跳的间隔 = 一跳的距离 / 速度，没有别的限制）'
  const speedInput = document.createElement('input')
  speedInput.type = 'range'
  speedInput.min = String(SPEED_MIN)
  speedInput.max = String(SPEED_MAX)
  speedInput.step = '50'
  speedInput.value = String(speed)
  const speedVal = document.createElement('span')
  speedVal.className = 'gallery-speed-val'
  const syncSpeed = () => { speedVal.textContent = `${speed}` }
  speedInput.addEventListener('input', () => {
    speed = Number(speedInput.value)
    syncSpeed()
    // 隐私模式下 setItem 会抛，但速度本身已经生效，不该因为存不下就报错
    try { localStorage.setItem(SPEED_KEY, String(speed)) } catch { /* 存不下就只在本次生效 */ }
  })
  syncSpeed()
  speedWrap.append(speedInput, speedVal)

  // 只在分段模式下有意义（连续模式没有"跳一下多远"这回事），显隐交给 syncMode
  const stepRatioWrap = document.createElement('label')
  stepRatioWrap.className = 'gallery-speed'
  stepRatioWrap.title = '分段模式下每次跳多远（占可视区域的百分比），跳得太碎和连续滚动没区别，跳得太远容易跟丢位置'
  const stepRatioInput = document.createElement('input')
  stepRatioInput.type = 'range'
  stepRatioInput.min = String(Math.round(STEP_RATIO_MIN * 100))
  stepRatioInput.max = String(Math.round(STEP_RATIO_MAX * 100))
  stepRatioInput.step = '5'
  stepRatioInput.value = String(Math.round(stepRatio * 100))
  const stepRatioVal = document.createElement('span')
  stepRatioVal.className = 'gallery-speed-val'
  const syncStepRatio = () => { stepRatioVal.textContent = `${Math.round(stepRatio * 100)}%` }
  stepRatioInput.addEventListener('input', () => {
    stepRatio = Number(stepRatioInput.value) / 100
    syncStepRatio()
    syncMode()      // 分段模式的提示文字里带百分比，拖动时顺带刷新
    try { localStorage.setItem(STEP_RATIO_KEY, String(stepRatio)) } catch { /* 存不下就只在本次生效 */ }
  })
  syncStepRatio()
  stepRatioWrap.append(stepRatioInput, stepRatioVal)

  syncMode()

  // 「更多」：详情（标题 / 单元 / 标签，标签可点击）。沉浸时页面头部是藏起来的，所以这里也要有入口
  const moreWrap = document.createElement('div')
  moreWrap.className = 'gallery-more'
  const moreBtn = mk('gallery-more-btn', '更多 ▾', '更多')
  const moreMenu = document.createElement('div')
  moreMenu.className = 'gallery-more-menu'
  moreMenu.hidden = true
  const detailBtn = mk('gallery-detail-btn', '详情', '标题、标签等详情；标签可点击搜索')
  // 滚动设置（模式 / 速度 / 分段比例）放在这个视图自己的「更多」里；自动 = 一直按住 ▼，用的就是这些
  const scrollGroup = document.createElement('div')
  scrollGroup.className = 'gallery-more-group'
  const scrollTitle = document.createElement('span')
  scrollTitle.className = 'gallery-more-title'
  scrollTitle.textContent = '滚动（▼ / 自动）'
  const autoRateWrap = document.createElement('label')
  autoRateWrap.className = 'gallery-speed gallery-auto-rate'
  autoRateWrap.title = '「⇊ 自动」多久点一次 ▼：每秒几次（分段模式：每次点一下 = 跳一次，距离 / 动画用下面的分段比例）。连续模式和最右的「持续」= 一直按住 ▼，用下面的速度。和媒体库「更多」里的自动滚动是同一个设置'
  const autoRateName = document.createElement('span')
  autoRateName.textContent = '自动滚动'
  const autoRateInput = document.createElement('input')
  autoRateInput.type = 'range'
  autoRateInput.className = 'gallery-auto-rate-input'
  const autoRateVal = document.createElement('span')
  autoRateVal.className = 'gallery-speed-val'
  bindScrollAutoRate(autoRateInput, autoRateVal)
  autoRateWrap.append(autoRateName, autoRateInput, autoRateVal)
  scrollGroup.append(scrollTitle, modeBtn, autoRateWrap, speedWrap, stepRatioWrap)
  moreMenu.append(scrollGroup, detailBtn)
  moreWrap.append(moreBtn, moreMenu)
  moreBtn.addEventListener('click', (event) => { event.stopPropagation(); moreMenu.hidden = !moreMenu.hidden })
  detailBtn.addEventListener('click', (event) => { event.stopPropagation(); moreMenu.hidden = true; toggleMediaDetail() })
  document.addEventListener('click', (event) => { if (!moreMenu.hidden && !moreWrap.contains(event.target)) moreMenu.hidden = true })

  bar.append(back, prevCh, info, nextCh, toc, widthBtn, moreWrap, exitBtn)
  els.app.append(bar)

  const syncInfo = () => {
    info.textContent = chapter.label()
    prevCh.disabled = !chapter.canPrev()
    nextCh.disabled = !chapter.canNext()
    if (chapter.toc === false) toc.hidden = true
    else syncImmersiveToc(toc)
  }
  galleryImmersiveSync = syncInfo

  // —— 贴边唤出，和视频/epub 同一套手感 ——
  const EDGE = 72
  const HIDE_DELAY = 2400
  let timer = null
  // 目录下拉展开时焦点在 select 上，这时收起控制条会直接把下拉关掉
  const held = () => widthAdjustCleanup || bar.matches(':hover') || document.activeElement?.tagName === 'SELECT' || !moreMenu.hidden || (mediaDetailPanel && !mediaDetailPanel.hidden)
  const setVisible = (v) => els.app.classList.toggle('stream-chrome-visible', v)
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { if (held()) { schedule(); return } setVisible(false) }, HIDE_DELAY)
  }
  const reveal = () => { setVisible(true); schedule() }
  const onPointerMove = (event) => {
    const nearTop = event.clientY <= EDGE
    const nearBottom = event.clientY >= window.innerHeight - EDGE
    if (!nearTop && !nearBottom) return
    // 右边那条是图片区的滚动条（上下拖的框）：鼠标在滚动条上、又在底部时不弹控制条，免得拖到底就被它盖住
    if (!nearTop) {
      const rect = content.getBoundingClientRect()
      const scrollbar = content.offsetWidth - content.clientWidth
      if (scrollbar > 0 && event.clientX >= rect.right - scrollbar - 12) return
    }
    reveal()
  }
  document.addEventListener('mousemove', onPointerMove)
  widthBtn.addEventListener('click', () => {
    setVisible(true)
    clearTimeout(timer)
    toggleImageWidthAdjust({ scroller: content, buttons: [widthBtn] })
  })

  // —— 左右点击切章 ——
  // 滚动看图时手会在图上拖，不能用裸 click：只认「位移小 + 没有选区 +
  // 没点在可交互元素上」的点击。.viewer-sentinel 是「加载更多」，点它只该加载。
  let downAt = null
  // 只认主键，原因同 EPUB 沉浸态：侧键也会派发 pointerdown/pointerup，不过滤就会
  // 被当成一次点击，在左/右 30% 区域直接触发「上一章/下一章」。
  const onDown = (event) => {
    if (event.button !== 0) return
    downAt = { x: event.clientX, y: event.clientY }
  }
  const onUp = (event) => {
    if (event.button !== 0) return
    const start = downAt
    downAt = null
    if (!start) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return
    if (String(window.getSelection?.() || '').length > 0) return
    if (event.target?.closest?.('a[href], button, select, input, .viewer-sentinel')) return
    const rect = content.getBoundingClientRect()
    // 滚动条那条在 rect 里、不在 clientWidth/clientHeight 里。
    // 用 rect.width 算比例的话，点右侧滚动条 ratio≈0.99 会被当成「下一章」。
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    if (x >= content.clientWidth || y >= content.clientHeight) return
    const ratio = x / Math.max(1, content.clientWidth)
    if (ratio < 0.3) {
      if (chapter.canPrev()) { chapter.prev(); setTimeout(syncInfo, 400) }
    } else if (ratio > 0.7) {
      if (chapter.canNext()) { chapter.next(); setTimeout(syncInfo, 400) }
    } else if (els.app.classList.contains('stream-chrome-visible')) setVisible(false)
    else reveal()
  }
  content.addEventListener('pointerdown', onDown)
  content.addEventListener('pointerup', onUp)

  const onKey = (event) => {
    // 调宽度期间 Esc/Enter/左右键归参考线层管：Esc 是取消调整，不是退出沉浸，左右键也不能翻章
    if (widthAdjustCleanup) return
    if (event.key === 'Escape') {
      event.preventDefault()
      exitGalleryImmersive({ remember: true })
    } else if (event.key === 'ArrowLeft') {
      if (chapter.canPrev()) { chapter.prev(); setTimeout(syncInfo, 400) }
    } else if (event.key === 'ArrowRight') {
      if (chapter.canNext()) { chapter.next(); setTimeout(syncInfo, 400) }
    }
  }
  document.addEventListener('keydown', onKey)

  // 「返回」是看完了要走，不是「不想要沉浸」，所以不改偏好
  back.addEventListener('click', () => { exitGalleryImmersive(); chapter.back() })
  exitBtn.addEventListener('click', () => exitGalleryImmersive({ remember: true }))
  prevCh.addEventListener('click', () => { chapter.prev(); setTimeout(syncInfo, 400) })
  nextCh.addEventListener('click', () => { chapter.next(); setTimeout(syncInfo, 400) })
  bar.addEventListener('click', (event) => event.stopPropagation())

  view.classList.add('stream-page-fullscreen')
  els.app.classList.add('stream-immersive')
  galleryImmersiveView = view.id
  galleryImmersiveKind = kind
  galleryImmersiveJumpOnce = jumpOnce
  toggle?.classList.add('active')
  toggle?.blur()
  syncInfo()
  reveal()

  galleryImmersive = () => {
    exitWidthAdjust({ apply: false })
    clearTimeout(timer)
    stopScroll()
    clearTimeout(dimTimer)
    document.removeEventListener('mousemove', bumpNav)
    for (const type of ['wheel', 'touchstart', 'keydown']) window.removeEventListener(type, userStopsAuto, { capture: true })
    nav.remove()
    document.removeEventListener('mousemove', onPointerMove)
    document.removeEventListener('keydown', onKey)
    content.removeEventListener('pointerdown', onDown)
    content.removeEventListener('pointerup', onUp)
    bar.remove()
    view.classList.remove('stream-page-fullscreen')
    els.app.classList.remove('stream-immersive', 'stream-chrome-visible')
    toggle?.classList.remove('active')
  }
}

// 拖动调宽度：全程只移动参考线，一个字都不重排。
// 改 --media-page-width 会让浏览器立刻重排多列，拖动时每帧都重排整章会卡，
// 所以宽度只在"确认退出"那一刻写入，整本只重排一次。
// EPUB 和图片共用这套交互（openWidthAdjust），各自只提供「宽度范围、怎么应用」，
// 宽度各存各的：文字适合的栏宽和看图适合的宽度不是一回事。
let widthAdjustCleanup = null

function exitWidthAdjust({ apply = false, width = 0 } = {}) {
  if (!widthAdjustCleanup) return
  const finish = widthAdjustCleanup
  widthAdjustCleanup = null
  finish(apply, width)
}

// host：水平范围和居中基准（取内容盒，不含滚动条/边框）；vertical：垂直范围跟谁走；
// available：能调到的最大宽度，拉到它就是「铺满」；current：当前宽度；
// onApply(width)：确认时调用，width 为数字(px)、'full'(铺满) 或 null(重置默认，仅 reset 存在时)；
// reset：{ label }，有就在提示条里多一个「重置」按钮
// anchorLeft：有就是「单边模式」（卡片宽度）：左线固定在 anchorLeft()（屏幕 x），只拖右线，宽度 = 右线 − 左线；没有就是居中对称（阅读 / 图片 / 页面宽度）
// unit：提示条上数字后面的文字
function openWidthAdjust({ host, vertical, min, available, current, onApply, reset = null, buttons = [], adjustingEl = null, anchorLeft = null, unit = 'px', noFull = false }) {
  const layer = document.createElement('div')
  layer.className = 'media-width-layer'
  const left = document.createElement('div')
  left.className = 'media-width-edge media-width-edge-left'
  const right = document.createElement('div')
  right.className = 'media-width-edge media-width-edge-right'
  const label = document.createElement('div')
  label.className = 'media-width-label'
  const labelText = document.createElement('span')
  label.append(labelText)
  let resetBtn = null
  if (reset) {
    resetBtn = document.createElement('button')
    resetBtn.type = 'button'
    resetBtn.className = 'media-width-reset'
    resetBtn.textContent = reset.label || '重置'
    resetBtn.title = '恢复默认宽度并退出'
    label.append(resetBtn)
  }
  layer.append(left, right, label)
  document.body.append(layer)

  let width = Math.max(min, Math.min(available, Math.round(current || available)))

  // 内容盒的水平位置：.media-reader-content / .viewer-grid 自己是滚动容器，右边可能有滚动条、
  // 左右有边框，居中基准必须是内容盒（clientLeft/clientWidth），否则参考线和图实际居中的位置对不上。
  const box = () => {
    const rect = host.getBoundingClientRect()
    return { left: rect.left + host.clientLeft, width: host.clientWidth, outerLeft: rect.left, outerWidth: rect.width }
  }
  const paint = () => {
    // 参考线层必须用 fixed 按屏幕矩形定位：.media-reader-content 是横向
    // 滚动容器，absolute 相对的是 padding box，不随 scrollLeft 走 —— 翻过页
    // 之后（scrollLeft 几千）参考线会被甩出视口左边。
    // 垂直范围跟正文走，水平范围跟整块阅读区走。
    const rect = vertical.getBoundingClientRect()
    const b = box()
    layer.style.left = `${b.outerLeft}px`
    layer.style.top = `${rect.top}px`
    layer.style.width = `${b.outerWidth}px`
    layer.style.height = `${rect.height}px`
    const pad = anchorLeft ? anchorLeft() - b.outerLeft : Math.max(0, (b.left - b.outerLeft) + (b.width - width) / 2)
    left.style.left = `${pad}px`
    right.style.left = `${pad + width}px`
    labelText.textContent = `${Math.round(width)} ${unit}${width >= available && !noFull ? '（铺满）' : ''}`
  }
  paint()

  // 列是居中的，必须对称：拖右边时左边同步内移，否则确认后内容重新居中，
  // 和拖的时候看到的位置对不上。
  let dragging = null
  let moved = false
  const onDown = (event, side) => {
    dragging = side
    moved = false
    event.preventDefault()
    event.stopPropagation()
  }
  const onMove = (event) => {
    if (!dragging) return
    const b = box()
    const centre = b.left + b.width / 2
    const half = dragging === 'left' ? centre - event.clientX : event.clientX - centre
    width = Math.max(min, Math.min(available, Math.round(anchorLeft ? event.clientX - anchorLeft() : half * 2)))
    moved = true
    paint()
  }
  const onUp = () => { dragging = null }
  if (anchorLeft) left.style.pointerEvents = 'none'   // 单边模式：左线只是参考，不能拖
  else left.addEventListener('pointerdown', (e) => onDown(e, 'left'))
  right.addEventListener('pointerdown', (e) => onDown(e, 'right'))
  document.addEventListener('pointermove', onMove)
  document.addEventListener('pointerup', onUp)
  window.addEventListener('resize', paint)
  const onKey = (event) => {
    if (event.key !== 'Escape' && event.key !== 'Enter') return
    // 焦点还在「宽度」按钮上，Enter 会先走到这里、再触发按钮自身的默认激活，
    // 结果刚退出就又被重新打开。必须拦掉默认行为。
    event.preventDefault()
    if (event.key === 'Escape') exitWidthAdjust({ apply: false })
    else exitWidthAdjust({ apply: true, width })
  }
  document.addEventListener('keydown', onKey)
  // 点参考线以外的空白 = 确认。必须排掉拖动：pointerdown 在参考线上、
  // pointerup 落在层背景上时，浏览器会在共同祖先（layer）上合成一次 click，
  // target 同样是 layer —— 不防的话每次拖完松手都会自动确认，Esc 没机会取消。
  layer.addEventListener('click', (event) => {
    if (event.target !== layer || moved) { moved = false; return }
    exitWidthAdjust({ apply: true, width })
  })
  let resetRequested = false
  resetBtn?.addEventListener('pointerdown', (event) => event.stopPropagation())
  resetBtn?.addEventListener('click', (event) => {
    event.stopPropagation()
    resetRequested = true
    exitWidthAdjust({ apply: true, width })
  })

  for (const button of buttons) { button?.blur(); button?.classList.add('active') }
  adjustingEl?.classList.add('width-adjusting')

  widthAdjustCleanup = (apply, finalWidth) => {
    document.removeEventListener('pointermove', onMove)
    document.removeEventListener('pointerup', onUp)
    window.removeEventListener('resize', paint)
    document.removeEventListener('keydown', onKey)
    layer.remove()
    for (const button of buttons) button?.classList.remove('active')
    adjustingEl?.classList.remove('width-adjusting')
    if (!apply) return
    // 到这一刻才真正改宽度，拖动过程中一个字/一张图都没动
    if (resetRequested) { onApply(null); return }
    onApply(finalWidth >= available && !noFull ? 'full' : finalWidth)
  }
}

function toggleWidthAdjust() {
  if (widthAdjustCleanup) { exitWidthAdjust({ apply: false }); return }
  const content = els.mediaReaderContent
  if (content.querySelector('.media-image-list')) { toggleImageWidthAdjust({ scroller: content }); return }
  if (!content.querySelector('.media-html-pages')) return

  // 水平范围必须按父容器量：正文容器自己被 max-width 收到了一页宽，
  // 拿它算 available 会让宽度只能越调越窄、再也拉不回铺满。
  const host = content.parentElement || content
  const available = Math.max(320, host.clientWidth - 56)
  const limit = loadEpubPageWidth()
  openWidthAdjust({
    host,
    vertical: content,
    min: 320,
    available,
    current: limit > 0 ? Math.min(limit, available) : available,
    buttons: [els.mediaWidthAdjust],
    adjustingEl: els.mediaReaderContent,
    onApply: (width) => {
      const anchor = mediaPageAnchor()
      saveEpubPageWidth(width === 'full' || width === null ? 0 : width)
      layoutMediaPages({ anchor })
      scheduleLibraryProgressSave()
    },
  })
}

// —— 图片宽度（媒体浏览的图集 / 图片浏览 tab / 两处沉浸态共用一份）——
// 存浏览器本地，和 EPUB 的阅读宽度分开。没存过 = 保持原来的默认（普通图封顶 980px、长条图 690px），
// 存了之后图片真正按这个宽度缩放：比它窄的图会被放大、比它宽的会被缩小，长条图也一样。
const IMAGE_WIDTH_KEY = 'copymanga.imageWidth'
const IMAGE_WIDTH_MIN = 240

function loadImageWidth() {
  const raw = localStorage.getItem(IMAGE_WIDTH_KEY)
  if (raw === 'full') return 'full'
  const n = Number(raw)
  return Number.isFinite(n) && n >= IMAGE_WIDTH_MIN ? n : 0   // 0 = 默认
}

function saveImageWidth(value) {
  if (value === 'full' || value > 0) localStorage.setItem(IMAGE_WIDTH_KEY, String(value === 'full' ? 'full' : Math.round(value)))
  else localStorage.removeItem(IMAGE_WIDTH_KEY)
}

// 图片列表容器（.media-image-list / .viewer-grid）上套用已存的宽度。className 会在换章节时被整个重写，
// 所以每次渲染完都要调一次；变量写在 style 上，类用来切换 CSS 规则。
function applyStoredImageWidth(list) {
  if (!list) return
  const saved = loadImageWidth()
  list.classList.toggle('custom-image-width', saved !== 0)
  if (saved === 0) list.style.removeProperty('--image-width')
  else list.style.setProperty('--image-width', saved === 'full' ? '100%' : `${saved}px`)
}

// 当前看的位置：第一张还露在视口里的图，以及视口顶边落在它的哪个比例上。
// 宽度一变每张图的高度都变，不记下来滚动位置会"跳走"。
function imageScrollAnchor(scroller, list) {
  const top = scroller.getBoundingClientRect().top
  for (const img of list.querySelectorAll('img')) {
    const rect = img.getBoundingClientRect()
    if (rect.height > 0 && rect.bottom > top + 1) return { img, ratio: (top - rect.top) / rect.height }
  }
  return null
}

function restoreImageScrollAnchor(scroller, anchor) {
  if (!anchor?.img?.isConnected) return
  const top = scroller.getBoundingClientRect().top
  const rect = anchor.img.getBoundingClientRect()
  scroller.scrollTop += rect.top - (top - anchor.ratio * rect.height)
}

function toggleImageWidthAdjust({ scroller, buttons = [] }) {
  if (widthAdjustCleanup) { exitWidthAdjust({ apply: false }); return }
  const list = scroller?.querySelector?.('.media-image-list') || (scroller?.classList?.contains('viewer-grid') ? scroller : null)
  if (!list || !list.querySelector('img')) return
  const cs = getComputedStyle(scroller)
  const available = Math.max(IMAGE_WIDTH_MIN, Math.floor(scroller.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)))
  const saved = loadImageWidth()
  // 没存过时用第一张图现在的实际显示宽度当起点（普通图 980、长条图 690，或窄屏下的容器宽度）
  const firstWidth = Math.round(list.querySelector('img')?.getBoundingClientRect().width || 0)
  openWidthAdjust({
    host: scroller,
    vertical: scroller,
    min: IMAGE_WIDTH_MIN,
    available,
    current: saved === 'full' ? available : (saved || firstWidth || Math.min(980, available)),
    reset: { label: '重置默认' },
    buttons,
    adjustingEl: scroller,
    onApply: (value) => {
      const anchor = imageScrollAnchor(scroller, list)
      saveImageWidth(value === null ? 0 : value)
      applyStoredImageWidth(list)
      restoreImageScrollAnchor(scroller, anchor)
      // 图片是异步解码、按 height:auto 排版，下一帧才稳定，再对一次
      requestAnimationFrame(() => restoreImageScrollAnchor(scroller, anchor))
    },
  })
}

// —— 阅读页「更多 › 详情」：标题 / 单元 / 标签。标签就是 .tag-pill[data-tag]，点击走全局那套（和媒体库卡片上的标签一样，含新标签页规则） ——
let mediaDetailPanel = null
function hideMediaDetail() {
  if (mediaDetailPanel) {
    mediaDetailPanel.hidden = true
    if (mediaDetailPanel.parentElement !== document.body) document.body.append(mediaDetailPanel)
  }
  els.mediaDetailToggle?.classList.remove('active')
}
function renderMediaDetail() {
  const reader = currentMediaReader
  const stored = currentLibraryItem?.itemId === reader?.item?.itemId && currentLibraryItem?.type === reader?.item?.type ? currentLibraryItem : {}
  const item = { ...stored, ...(reader?.item || {}) }
  const tags = [...new Set([...(reader?.item?.tags || []), ...(stored.tags || [])])]
  if (!mediaDetailPanel) {
    mediaDetailPanel = document.createElement('div')
    mediaDetailPanel.className = 'media-detail-panel'
    mediaDetailPanel.hidden = true
    document.body.append(mediaDetailPanel)
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !mediaDetailPanel.hidden) hideMediaDetail() })
    // 点面板和「详情」按钮以外的地方收起；点标签（跳去搜索）时面板也跟着收起
    document.addEventListener('click', (event) => {
      if (mediaDetailPanel.hidden) return
      if (mediaDetailPanel.contains(event.target)) {
        if (event.target.closest?.('.tag-pill')) {
          hideMediaDetail()
          if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
        }
        return
      }
      if (els.mediaDetailToggle?.contains(event.target) || event.target.closest?.('.gal-detail-btn, .gal-browse-detail-btn')) return
      hideMediaDetail()
    }, true)
  }
  const rows = []
  const row = (label, value) => { if (value) rows.push(`<div class="media-detail-row"><span class="media-detail-label">${escapeHtml(label)}</span><span class="media-detail-value">${escapeHtml(String(value))}</span></div>`) }
  const displayTitle = libraryDisplayTitle(item)
  row('标题', displayTitle)
  if (item.title && item.title !== displayTitle) row('原始标题', item.title)
  if (reader?.type === 'gal') {
    if (item.config?.game?.title !== displayTitle) row('游戏', item.config?.game?.title)
    row('游戏 ID', item.config?.game?.id)
    row('位置', reader.node?.breadcrumb?.map(n => n.title).filter(Boolean).join(' / ') || reader.node?.title)
  }
  row('当前单元', reader?.unit?.title)
  row('章节', reader?.section?.title)
  row('类型', libraryItemSummary(item).typeLabel)
  const pills = tags.map((tag) => `<span class="tag-pill" data-tag="${escapeHtml(tag)}" title="${escapeHtml(tag)}">${escapeHtml(tag)}</span>`).join('')
  mediaDetailPanel.dataset.kind = libraryEntryKind(item)   // 点标签用新标签页时，按这个类型/导入方案查配置（和库页卡片一致）
  mediaDetailPanel.dataset.profile = libraryProfileOf(item)
  mediaDetailPanel.innerHTML = `${rows.join('')}<div class="media-detail-row"><span class="media-detail-label">标签（${tags.length}）</span><span class="tag-list media-detail-tags">${pills || '<span class="muted">没有标签</span>'}</span></div>`
}
function toggleMediaDetail() {
  if (!currentMediaReader) return
  renderMediaDetail()
  const host = document.fullscreenElement || document.body
  if (mediaDetailPanel.parentElement !== host) host.append(mediaDetailPanel)
  mediaDetailPanel.hidden = !mediaDetailPanel.hidden
  els.mediaDetailToggle?.classList.toggle('active', !mediaDetailPanel.hidden)
  els.mediaMore?.removeAttribute('open')
}
els.mediaDetailToggle?.addEventListener('click', toggleMediaDetail)

function mediaScrollRatio() {
  if (currentMediaReader?.type === 'gal') return galRatio
  if (currentMediaReader?.type !== 'html') return currentMediaReader?.type === 'images' ? 1 : 0.1
  return mediaPageCount <= 1 ? 1 : Math.max(0, Math.min(1, mediaPageIndex / (mediaPageCount - 1)))
}

function updateMediaPageControls() {
  epubBookSliderSync?.()
  // epub(html) 调阅读宽度，图集(images) 调图片宽度
  if (els.mediaWidthAdjust) els.mediaWidthAdjust.disabled = !['html', 'images'].includes(currentMediaReader?.type)
  if (els.mediaDetailToggle) els.mediaDetailToggle.disabled = !currentMediaReader
  // 沉浸五种内容都支持：epub 分页翻、图集滚动看、音视频铺满播、Gal 剧情播放
  if (els.mediaImmersive) {
    els.mediaImmersive.disabled = !['html', 'images', 'audio', 'video', 'gal'].includes(currentMediaReader?.type)
  }
  const isHtml = currentMediaReader?.type === 'html'
  els.mediaPagePrev.disabled = !isHtml || mediaPageIndex <= 0
  els.mediaPageNext.disabled = !isHtml || (mediaPageIndex >= mediaPageCount - 1 && !currentMediaReader?.sectionNavigation?.next && !currentMediaReader?.navigation?.next)
  if (isHtml) {
    const sectionText = currentMediaReader.section ? ` · ${currentMediaReader.section.index + 1}/${currentMediaReader.sections?.length || 1}` : ''
    els.mediaReaderMeta.textContent = `${currentMediaReader.item?.title || currentLibraryItem?.title || ''} · ${(currentMediaReader.unit?.index || 0) + 1}/${currentLibraryUnits.length}${sectionText} · 第 ${mediaPageIndex + 1}/${mediaPageCount} 页`
  }
}

function mediaReaderThemeClass() {
  const theme = els.mediaReaderTheme?.value || 'light'
  return `reader-theme-${['light', 'dark', 'warm', 'sepia'].includes(theme) ? theme : 'light'}`
}

function applyMediaReaderTheme() {
  const themeClass = mediaReaderThemeClass()
  els.mediaViewerView.classList.remove(...mediaReaderThemeClasses)
  els.mediaViewerView.classList.add(themeClass)
  return themeClass
}

function applySiteTheme(theme) {
  const normalized = ['light', 'dark', 'warm', 'sepia'].includes(theme) ? theme : 'light'
  els.app.classList.remove(...siteThemeClasses)
  els.app.classList.add(`site-theme-${normalized}`)
  return normalized
}

async function saveLibraryProgress(scrollRatio = mediaScrollRatio(), reader = currentMediaReader) {
  const owner = readerOwner(reader)
  if (!owner || !reader?.unit) return
  const saved = await api(`/api/library/items/${encodeURIComponent(owner.type)}/${encodeURIComponent(owner.itemId)}/progress`, {
    method: 'POST',
    body: JSON.stringify({
      unitId: reader.unit.unitId,
      title: reader.unit.title,
      sectionId: reader.section?.sectionId || '',
      sectionTitle: reader.section?.title || '',
      scrollRatio,
      ...(reader.type === 'gal' && !galIsBrowsing(reader) ? { choices: galChoices } : {}),
    }),
  })
  // 后台续播写的是别的合集，不能拿它覆盖媒体库页正在用的进度
  if (isLibraryPageOwner(owner)) currentLibraryProgress = saved
  if (!(reader.type === 'audio' || reader.type === 'video')) {
    recordCurrentLibraryHistory({
      visit: false,
      reader,
      position: { kind: reader.type || '', seconds: 0, duration: 0, ratio: scrollRatio },
    }).catch(() => {})
  }
}

function scheduleLibraryProgressSave() {
  if (libraryProgressTimer) clearTimeout(libraryProgressTimer)
  libraryProgressTimer = setTimeout(() => {
    saveLibraryProgress().catch(() => {})
  }, 500)
}

els.favoriteRefresh.addEventListener('click', loadFavorite)
els.favoriteOrdering.addEventListener('change', loadFavorite)
els.discoverRefresh.addEventListener('click', () => {
  discoverOffset = 0
  loadDiscover()
})
els.chapterRefresh.addEventListener('click', () => {
  const selected = selectedComicByTarget.search
  if (selected.pathWord) loadComic(selected.pathWord, 'search', selected.title)
})
els.discoverChapterRefresh.addEventListener('click', () => {
  const selected = selectedComicByTarget.discover
  if (selected.pathWord) loadComic(selected.pathWord, 'discover', selected.title)
})
for (const control of [els.discoverOrdering, els.discoverTheme, els.discoverRegion, els.discoverStatus, els.discoverLimit]) {
  control.addEventListener('change', () => {
    discoverOffset = 0
    loadDiscover()
  })
}
els.discoverFirst.addEventListener('click', () => {
  discoverOffset = 0
  loadDiscover()
})
els.discoverPrev.addEventListener('click', () => {
  discoverOffset = Math.max(0, discoverOffset - Number(els.discoverLimit.value || 10))
  loadDiscover()
})
els.discoverNext.addEventListener('click', () => {
  discoverOffset += Number(els.discoverLimit.value || 10)
  loadDiscover()
})
els.discoverJump.addEventListener('click', () => {
  jumpDiscoverPage()
})
els.discoverPage.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') jumpDiscoverPage()
})
function jumpDiscoverPage() {
  const limit = Number(els.discoverLimit.value || 10)
  const totalPages = Math.max(1, Math.ceil(discoverTotal / limit))
  const page = Math.max(1, Math.min(totalPages, Math.floor(Number(els.discoverPage.value || 1))))
  discoverOffset = (page - 1) * limit
  loadDiscover()
}
els.downloadedRefresh.addEventListener('click', () => {
  loadDownloaded()
})
els.downloadedFirst.addEventListener('click', () => {
  downloadedPage = 1
  loadDownloaded()
})
els.downloadedPrev.addEventListener('click', () => {
  downloadedPage = Math.max(1, downloadedPage - 1)
  loadDownloaded()
})
els.downloadedNext.addEventListener('click', () => {
  downloadedPage = Math.min(downloadedTotalPages, downloadedPage + 1)
  loadDownloaded()
})
els.downloadedJump.addEventListener('click', jumpDownloadedPage)
els.downloadedPage.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') jumpDownloadedPage()
})
els.downloadedKeyword.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    downloadedPage = 1
    loadDownloaded()
  }
})
els.downloadedKeyword.addEventListener('change', () => {
  downloadedPage = 1
  loadDownloaded()
})
els.downloadedLimit.addEventListener('change', () => {
  downloadedPage = 1
  loadDownloaded()
})
els.downloadedReadFilter.addEventListener('change', () => {
  downloadedPage = 1
  loadDownloaded()
})
els.downloadedImageFilter.addEventListener('change', () => {
  downloadedPage = 1
  loadDownloaded()
})
els.downloadedComicRefresh.addEventListener('click', () => {
  if (currentDownloadedComicPathWord) loadDownloadedComic(currentDownloadedComicPathWord, { refreshOnly: true })
})
els.downloadedMarkAllRead.addEventListener('click', async () => {
  if (!currentDownloadedComic?.comicPathWord || !currentDownloadedComic.chapters?.length) return
  try {
    setLoading(els.downloadedMarkAllRead, true)
    const progress = await api('/api/reading-progress/mark-all', {
      method: 'POST',
      body: JSON.stringify(currentDownloadedComic),
    })
    readingProgress[progress.comicPathWord] = progress
    applyReadingColors(progress.comicPathWord)
    renderDownloaded(downloaded)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.downloadedMarkAllRead, false)
  }
})
els.libraryRefresh.addEventListener('click', loadLibraryItems)
els.libraryIndexRebuild?.addEventListener('click', rebuildLibraryIndex)
els.librarySearch?.addEventListener('click', () => {
  libraryPage = 1
  loadLibraryItems()
})
els.libraryType.addEventListener('change', () => {
  libraryPage = 1
  loadLibraryItems()
})
els.libraryTagSearch.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    libraryPage = 1
    loadLibraryItems()
  }
})
els.libraryTagClear?.addEventListener('click', () => {
  els.libraryTagSearch.value = ''
  els.libraryTagSearch.focus()
})
els.libraryFirst?.addEventListener('click', () => {
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
})
els.libraryPrev?.addEventListener('click', () => {
  libraryPage = Math.max(1, libraryPage - 1)
  loadLibraryItems().catch((error) => alert(error.message))
})
els.libraryNext?.addEventListener('click', () => {
  libraryPage = Math.min(libraryTotalPages, libraryPage + 1)
  loadLibraryItems().catch((error) => alert(error.message))
})
els.libraryJump?.addEventListener('click', jumpLibraryPage)
els.libraryPage?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') jumpLibraryPage()
})
els.libraryLimit?.addEventListener('change', () => {
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
})
els.librarySort?.addEventListener('change', () => {
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
})
syncLibrarySourceProfileOptions()
renderLibrarySearchPresetOptions()
// 下拉框选中只是选中，不自动应用——按你的要求，点"加载"才真的把这个预设的
// 6 项值填回控件并触发搜索。选中时顺手把名称输入框也填上，方便直接点"保存"
// 就地更新这条预设，不用重新手打一遍名字。
els.librarySearchPresetSelect?.addEventListener('change', () => {
  if (els.librarySearchPresetSelect.value && els.librarySearchPresetName) {
    els.librarySearchPresetName.value = els.librarySearchPresetSelect.value
  }
})
els.librarySearchPresetLoad?.addEventListener('click', () => {
  const name = els.librarySearchPresetSelect?.value
  if (!name) return alert('请先在下拉框里选一个预设')
  const preset = loadLibrarySearchPresets().find((p) => p.name === name)
  if (!preset) return alert('这个预设已经不存在了，刷新一下列表')
  applyLibrarySearchPresetFields(preset)
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
})
els.librarySearchPresetSave?.addEventListener('click', () => {
  const name = (els.librarySearchPresetName?.value || '').trim()
  if (!name) return alert('请先填一个预设名称')
  const presets = loadLibrarySearchPresets()
  const fields = currentLibrarySearchPresetFields()
  const existingIndex = presets.findIndex((p) => p.name === name)
  if (existingIndex >= 0) {
    presets[existingIndex] = { name, ...fields }
  } else {
    if (presets.length >= LIBRARY_SEARCH_PRESETS_MAX) {
      return alert(`最多保存 ${LIBRARY_SEARCH_PRESETS_MAX} 条预设，先删几条再存`)
    }
    presets.push({ name, ...fields })
  }
  saveLibrarySearchPresets(presets)
  renderLibrarySearchPresetOptions()
  els.librarySearchPresetSelect.value = name
})
els.librarySearchPresetDelete?.addEventListener('click', () => {
  const name = els.librarySearchPresetSelect?.value
  if (!name) return alert('请先在下拉框里选一个要删除的预设')
  if (!confirm(`删除预设"${name}"？`)) return
  saveLibrarySearchPresets(loadLibrarySearchPresets().filter((p) => p.name !== name))
  renderLibrarySearchPresetOptions()
  if (els.librarySearchPresetName) els.librarySearchPresetName.value = ''
})
els.mergeRefresh?.addEventListener('click', () => {
  refreshMergeCandidates().catch((error) => alert(error.message))
  refreshAnidbDumpStatus().catch(() => {})
})
// 搜索改的是服务端过滤条件，必须回到第 1 页——不然在第 3 页改关键字，
// 过滤后可能一共就 1 页，拿到的是空列表，看着像「搜不到」。
function applyMergeKeyword() {
  mergeKeyword = (els.mergeKeyword?.value || '').trim()
  mergePage = 1
  resetMergePosition()
  loadMergeCandidates().catch((error) => alert(error.message))
}
els.mergeSearch?.addEventListener('click', applyMergeKeyword)
els.mergeKeyword?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') applyMergeKeyword()
})
// type=search 的小叉号走 input 事件而不是 keydown，不接的话清空后列表不动
els.mergeKeyword?.addEventListener('search', applyMergeKeyword)
els.mergePrev?.addEventListener('click', () => {
  if (mergePage > 1) { mergePage -= 1; resetMergePosition(); loadMergeCandidates().catch(() => {}) }
})
els.mergeNext?.addEventListener('click', () => {
  if (mergePage < mergeTotalPages) { mergePage += 1; resetMergePosition(); loadMergeCandidates().catch(() => {}) }
})
els.mergeJump?.addEventListener('click', jumpMergePage)
els.mergePage?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') jumpMergePage()
})
els.mergeLimit?.addEventListener('change', () => {
  mergePage = 1
  resetMergePosition()
  loadMergeCandidates().catch(() => {})
})
els.mergeVndbRefresh?.addEventListener('click', async () => {
  els.mergeVndbRefresh.disabled = true
  try {
    await api('/api/vndb/dump/refresh', { method: 'POST', body: '{}' })
  } catch (error) {
    els.mergeVndbStatus.textContent = `刷新失败：${error.message}`
  }
  refreshVndbDumpStatus().catch(() => {})
})
els.mergeDumpRefresh?.addEventListener('click', async () => {
  const button = els.mergeDumpRefresh
  button.disabled = true
  const original = button.textContent
  button.textContent = '刷新中...'
  try {
    const d = await api('/api/anidb/dump/refresh', { method: 'POST' })
    els.mergeDumpStatus.textContent = d.message || '已刷新'
    await refreshAnidbDumpStatus()
  } catch (error) {
    els.mergeDumpStatus.textContent = `刷新失败：${error.message}`
  } finally {
    button.disabled = false
    button.textContent = original
  }
})
els.mergeRunPage?.addEventListener('click', async () => {
  const button = els.mergeRunPage
  // 当前页全量：逐组串行执行，一组失败不影响后面的，最后汇总报告。
  // 必须复用同一个查询（含关键字），否则开着搜索点「合并当前页全部」，
  // 合掉的是未过滤的那一页——你根本没看见过的那些组。
  const data = await api(mergeCandidatesQuery())
  const groups = data.items || []
  if (!groups.length) return
  if (!confirm(`将合并当前页 ${groups.length} 组。源条目的文件会进 cache/library-trash（可人工取回），但元数据不保留，确定？`)) return
  button.disabled = true
  const original = button.textContent
  let ok = 0
  const failed = []
  for (const [index, group] of groups.entries()) {
    button.textContent = `合并中 ${index + 1}/${groups.length}`
    try {
      await runMergeGroup(group)
      ok += 1
    } catch (error) {
      failed.push(`${group.key}: ${error.message}`)
    }
  }
  button.disabled = false
  button.textContent = original
  // 和单组合并一致：不自动刷新。把合过的组就地标掉，列表留在原处等你自己点刷新。
  for (const card of els.mergeGroups.querySelectorAll('.merge-group')) {
    const key = card.querySelector('.merge-group-key')?.textContent || ''
    const group = groups.find((candidate) => candidate.key === key)
    if (group && !failed.some((line) => line.startsWith(`${group.key}: `))) {
      markMergeGroupDone(card, group, null)
    }
  }
  if (failed.length) alert(`成功 ${ok} 组，失败 ${failed.length} 组：\n${failed.join('\n')}`)
  else alert(`成功合并 ${ok} 组。列表没有自动刷新，点「重建索引并刷新」查看结果。`)
})
els.librarySourceProfile?.addEventListener('change', () => {
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
})
els.librarySeriesSubtitle?.addEventListener('change', () => {
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
})
els.seriesModalClose?.addEventListener('click', closeSeriesModal)
els.seriesModal?.querySelector('.series-modal-backdrop')?.addEventListener('click', closeSeriesModal)
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !els.seriesModal?.classList.contains('hidden')) closeSeriesModal()
})
// 鼠标后退/前进键（button 3/4）在媒体浏览/图片浏览里改派去做内容相关的动作，
// 不走浏览器默认的页面历史后退/前进——这个应用内部切 tab/视图不依赖浏览器历史。
// 这几个按钮不是任何浏览器一定会可靠发出来的——有驱动软件的鼠标可能在
// 操作系统层面直接把侧键模拟成 Alt+方向键或者直接调浏览器命令，网页这层
// 完全看不到事件，这种情况没法在代码里处理。
// 注意：侧键按下时浏览器除了 mousedown 还会派发 pointerdown/pointerup，沉浸态里
// 原有的"点击翻页/切章"处理器必须只认主键（event.button === 0），否则会把侧键
// 当成一次点击，跟这里的动作叠加（见 enterEpubImmersive/enterGalleryImmersive）。
// 还有一点实测出来的：浏览器原生的后退/前进导航是在 mouseup 时触发的，只在
// mousedown 里 preventDefault 拦不住（实测按一下后退键页面直接被导航到上一条历史），
// 实测只有 mouseup / pointerup 的 preventDefault 能拦住，mousedown / pointerdown /
// auxclick 都不行。所以 mousedown 里接管了这次按键就记一笔，对应的 mouseup 再拦。
// 没接管的场景（没在沉浸态、不是媒体浏览）不拦，浏览器的后退前进照常工作。
let sideButtonHandled = false
document.addEventListener('mousedown', (event) => {
  if (event.button !== 3 && event.button !== 4) return
  sideButtonHandled = false
  const delta = event.button === 3 ? -1 : 1
  // 图集沉浸态：「媒体浏览」里的图集和「图片浏览」tab 共用同一个
  // enterGalleryImmersive，不管当前在哪个视图，侧键都等价于分段模式的上下
  // 虚拟键点一下（跳一屏），所以放在 mediaViewerView 判断之前。
  if (galleryImmersiveJumpOnce) {
    event.preventDefault()
    sideButtonHandled = true
    galleryImmersiveJumpOnce(delta)
    return
  }
  if (!els.mediaViewerView?.classList.contains('active')) return
  const contentClass = els.mediaReaderContent?.classList
  if (contentClass?.contains('media-html')) {
    event.preventDefault()
    sideButtonHandled = true
    goPage(delta)
    // 沉浸条上的"n / m"页码要自己刷新：原来点击翻页的 onUp 翻完会 setTimeout(syncInfo)，
    // 这里没走那条路径就得补上，不然页面翻了、标签一直停在旧页码。
    // （跨章时整页重渲染会再同步一次，这里只管章内翻页。）
    syncEpubImmersive()
  } else if (contentClass?.contains('media-stream')) {
    if (!currentStreamSeekBy) return
    event.preventDefault()
    sideButtonHandled = true
    const seconds = Math.max(1, Math.min(120, Math.round(Number(localStorage.getItem('copymanga.mediaSeekSeconds'))) || 10))
    currentStreamSeekBy(delta * seconds)
  }
})
document.addEventListener('mouseup', (event) => {
  if (event.button !== 3 && event.button !== 4) return
  if (!sideButtonHandled) return
  sideButtonHandled = false
  event.preventDefault()
}, true)
els.libraryRunTagScripts.addEventListener('click', async () => {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId) return
  const actionIds = checkedTagScriptIds('library-tag-script')
  if (!actionIds.length) return alert('请选择元数据脚本')
  try {
    setLoading(els.libraryRunTagScripts, true)
    await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/metadata-actions`, {
      method: 'POST',
      body: JSON.stringify({ actionIds, force: true }),
    })
    setTimeout(() => selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId).catch(() => {}), 1500)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.libraryRunTagScripts, false)
  }
})

els.libraryRunPageTagScripts?.addEventListener('click', async () => {
  const actionIds = checkedTagScriptIds('library-tag-script')
  if (!actionIds.length) return alert('请选择元数据脚本')
  const items = currentLibraryPageItems()
  if (!items.length) return alert('当前页没有媒体')
  if (!confirm(`对当前页 ${items.length} 个媒体执行选中的元数据脚本吗？`)) return
  try {
    setLoading(els.libraryRunPageTagScripts, true)
    for (const item of items) {
      await api(`/api/library/items/${encodeURIComponent(item.type)}/${encodeURIComponent(item.itemId)}/metadata-actions`, {
        method: 'POST',
        body: JSON.stringify({ actionIds, force: true }),
      })
    }
    await loadTagManager().catch(() => {})
    if (currentLibraryItem?.type && currentLibraryItem?.itemId) {
      setTimeout(() => selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId).catch(() => {}), 1500)
    }
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.libraryRunPageTagScripts, false)
  }
})

// 执行所有页：用当前筛选条件逐页翻，对搜出来的全部媒体执行。
// 每页都重新请求而不是先把所有 itemId 收齐——库可能很大，一次性拉全量既慢又占内存；
// 而且脚本执行本身就会改 tag，收齐的那份快照反而可能是过期的。
els.libraryRunAllTagScripts?.addEventListener('click', async () => {
  const actionIds = checkedTagScriptIds('library-tag-script')
  if (!actionIds.length) return alert('请选择元数据脚本')
  const limit = Math.max(1, Number(els.libraryLimit?.value || 10))
  let head
  try {
    head = await api(`/api/library/items?${libraryQueryParams(1, limit)}`)
  } catch (error) {
    return alert(`读取媒体列表失败：${error.message}`)
  }
  const meta = pageMeta(head, 1, limit)
  const total = meta.total || pageItems(head).length
  if (!total) return alert('当前搜索条件下没有媒体')
  if (!confirm(`将按当前搜索条件，对 ${meta.totalPages} 页共 ${total} 个媒体执行选中的元数据脚本。\n`
    + '这会排很多任务且无法中途撤销，确定继续？')) return

  const button = els.libraryRunAllTagScripts
  const original = button.textContent
  button.disabled = true
  let done = 0
  const failed = []
  try {
    for (let page = 1; page <= meta.totalPages; page += 1) {
      button.textContent = `第 ${page}/${meta.totalPages} 页`
      // 每页重新取：前面几页跑完后排序可能已经变（按更新时间排时尤其明显）。
      // 这点无法根治，所以把实际处理数报出来，让人能对账。
      const payload = await api(`/api/library/items?${libraryQueryParams(page, limit)}`)
      for (const item of pageItems(payload)) {
        try {
          await api(`/api/library/items/${encodeURIComponent(item.type)}/${encodeURIComponent(item.itemId)}/metadata-actions`, {
            method: 'POST',
            body: JSON.stringify({ actionIds, force: true }),
          })
          done += 1
        } catch (error) {
          failed.push(`${item.title || item.itemId}: ${error.message}`)
        }
      }
    }
  } finally {
    button.disabled = false
    button.textContent = original
  }
  await loadTagManager().catch(() => {})
  alert(failed.length
    ? `已提交 ${done} 个，失败 ${failed.length} 个：\n${failed.slice(0, 10).join('\n')}`
    : `已提交 ${done} 个媒体的脚本任务。任务队列同时只跑一个，完成需要时间。`)
})

els.libraryRunSelectedUnits.addEventListener('click', async () => {
  const unitIds = checkedLibraryUnitIds()
  if (!unitIds.length) return alert('请选择章节')
  await runMetadataActions({ unitIds, button: els.libraryRunSelectedUnits })
})

async function runMetadataActionsForUnit(unit) {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId || !unit?.unitId) return
  await runMetadataActions({ unitIds: [unit.unitId] })
}

function checkedLibraryUnitIds() {
  return [...els.libraryUnits.querySelectorAll('.unit-metadata-select:checked')]
    .map((input) => input.value)
    .filter(Boolean)
}

function currentLibraryPageItems() {
  return libraryItems
}

function updateLibraryMetadataActionButtons() {
  const hasScripts = tagScripts.some((script) => !script.error)
  const hasCurrentItem = Boolean(currentLibraryItem?.type && currentLibraryItem?.itemId)
  const hasPageItems = currentLibraryPageItems().length > 0
  if (els.libraryRunTagScripts) els.libraryRunTagScripts.disabled = !hasScripts || !hasCurrentItem
  if (els.libraryRunSelectedUnits) els.libraryRunSelectedUnits.disabled = !hasScripts || !hasCurrentItem
  if (els.libraryRunPageTagScripts) els.libraryRunPageTagScripts.disabled = !hasScripts || !hasPageItems
  // 「执行所有页」只要求选了脚本：它自己按筛选条件重新查，不依赖当前页已加载的内容。
  // 当初漏掉这行，按钮永远是 disabled——HTML 里写死了 disabled，没人解除就是个死按钮。
  if (els.libraryRunAllTagScripts) els.libraryRunAllTagScripts.disabled = !hasScripts
}

async function runMetadataActions({ unitIds = [], button = null } = {}) {
  if (!currentLibraryItem?.type || !currentLibraryItem?.itemId) return
  const selectedActionIds = checkedTagScriptIds('library-tag-script')
  const actionIds = unitIds.length ? filterTagScriptIdsByScope(selectedActionIds, 'unit') : selectedActionIds
  if (!actionIds.length) return alert(unitIds.length ? '请选择支持章节执行的元数据脚本' : '请选择元数据脚本')
  if (unitIds.length && selectedActionIds.length !== actionIds.length) {
    console.info('已跳过不支持章节执行的元数据脚本', selectedActionIds.filter((id) => !actionIds.includes(id)))
  }
  try {
    if (button) setLoading(button, true)
    await api(`/api/library/items/${encodeURIComponent(currentLibraryItem.type)}/${encodeURIComponent(currentLibraryItem.itemId)}/metadata-actions`, {
      method: 'POST',
      body: JSON.stringify({ actionIds, unitIds, force: true }),
    })
    setTimeout(() => selectLibraryItem(currentLibraryItem.type, currentLibraryItem.itemId).catch(() => {}), 1500)
  } catch (error) {
    alert(error.message)
  } finally {
    if (button) setLoading(button, false)
  }
}
els.tagManagerRefresh.addEventListener('click', () => loadTagManager())
els.tagScriptsReload.addEventListener('click', () => loadTagManager({ reloadScripts: true }))
els.tagScriptUpload.addEventListener('click', uploadTagScriptPackage)
els.tagManagerSearch?.addEventListener('click', () => {
  tagManagerPage = 1
  loadTagManager().catch((error) => alert(error.message))
})
els.tagManagerKeyword?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    tagManagerPage = 1
    loadTagManager().catch((error) => alert(error.message))
  }
})
els.tagManagerFirst?.addEventListener('click', () => {
  tagManagerPage = 1
  loadTagManager().catch((error) => alert(error.message))
})
els.tagManagerPrev?.addEventListener('click', () => {
  tagManagerPage = Math.max(1, tagManagerPage - 1)
  loadTagManager().catch((error) => alert(error.message))
})
els.tagManagerNext?.addEventListener('click', () => {
  tagManagerPage += 1
  loadTagManager().catch((error) => alert(error.message))
})
els.tagScriptsFirst?.addEventListener('click', () => {
  tagScriptsPage = 1
  loadTagManager().catch((error) => alert(error.message))
})
els.tagScriptsPrev?.addEventListener('click', () => {
  tagScriptsPage = Math.max(1, tagScriptsPage - 1)
  loadTagManager().catch((error) => alert(error.message))
})
els.tagScriptsNext?.addEventListener('click', () => {
  tagScriptsPage += 1
  loadTagManager().catch((error) => alert(error.message))
})
els.tagJobsFirst?.addEventListener('click', () => {
  tagJobsPage = 1
  loadTagManager().catch((error) => alert(error.message))
})
els.tagJobsPrev?.addEventListener('click', () => {
  tagJobsPage = Math.max(1, tagJobsPage - 1)
  loadTagManager().catch((error) => alert(error.message))
})
els.tagJobsNext?.addEventListener('click', () => {
  tagJobsPage += 1
  loadTagManager().catch((error) => alert(error.message))
})
els.historyRefresh.addEventListener('click', loadLibraryHistory)
els.historyType.addEventListener('change', loadLibraryHistory)
els.historyKeyword.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') loadLibraryHistory()
})
els.historyClear.addEventListener('click', async () => {
  const type = els.historyType.value || 'all'
  if (!confirm(`确定清空${type === 'all' ? '全部' : type}浏览历史吗？`)) return
  try {
    setLoading(els.historyClear, true)
    await api(`/api/library/history?type=${encodeURIComponent(type)}`, { method: 'DELETE' })
    await loadLibraryHistory()
    if (document.querySelector('#library-view')?.classList.contains('active')) await loadLibraryItems()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.historyClear, false)
  }
})
els.librarySaveTags.addEventListener('click', saveLibraryItemTags)
els.librarySubtitles.addEventListener('click', rescanLibrarySubtitles)
els.libraryThumbnails.addEventListener('click', regenerateLibraryThumbnails)
els.librarySample.addEventListener('click', async () => {
  if (!confirm('生成示例会在媒体库里新增一套测试 EPUB 合集。确定要继续吗？')) return
  try {
    setLoading(els.librarySample, true)
    const item = await api('/api/library/items/sample?type=epub', { method: 'POST', body: '{}' })
    if (els.libraryType.value !== 'epub' && els.libraryType.value !== 'all') els.libraryType.value = 'all'
    await loadLibraryItems()
    await selectLibraryItem(item.type, item.itemId)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.librarySample, false)
  }
})
els.mediaImportRefresh.addEventListener('click', loadMediaImportItems)
els.mediaImportType.addEventListener('change', () => {
  updateMediaImportControls()
  loadMediaImportItems()
})
els.mediaImportProfile.addEventListener('change', () => {
  applyMediaImportProfile()
  loadMediaImportItems()
})
els.mediaImportProfileConfigSave.addEventListener('click', async () => {
  try {
    const value = JSON.parse(els.mediaImportProfileConfig.value || '{}')
    await saveMediaImportProfileConfig(value)
  } catch (error) {
    alert(`导入方案配置无效：${error.message}`)
  }
})
els.galPresetRefresh.addEventListener('click', refreshGalPresetJson)
els.mediaImportProfileConfigReset.addEventListener('click', async () => {
  try {
    const key = els.mediaImportProfile.value
    await saveMediaImportProfileConfig(defaultMediaImportProfiles[key] || {})
  } catch (error) {
    alert(error.message)
  }
})
els.mediaImportItem.addEventListener('change', () => {
  const selected = els.mediaImportItem.selectedOptions?.[0]
  if (els.mediaImportItem.value) els.mediaImportTitle.value = selected?.dataset.title || selected?.textContent || ''
  updateMediaImportMeta()
})
els.mediaImportTitle.addEventListener('input', updateMediaImportMeta)
els.mediaImportSourcePath.addEventListener('input', updateMediaImportMeta)
let archiveJobTimer = null
function formatArchiveJob(job) {
  if (!job) return '没有任务'
  const p = job.report || job.progress || {}
  const lines = [`${job.kind === 'lrr-init' ? '迁移' : '导入'}任务：${job.status}${job.cancelRequested ? '（已请求取消）' : ''}${job.options?.dryRun ? ' · 试运行（dryRun）' : ''}${job.options?.overwrite ? ' · 覆盖' : ''}${job.options?.limit ? ` · 限量 ${job.options.limit}${(job.report || job.progress)?.limited ? '（已达上限）' : ''}` : ''}`]
  if (job.error) lines.push(`错误：${job.error}`)
  if (job.kind === 'lrr-init') {
    const skippedExt = Object.entries(p.skippedExtension || {}).map(([ext, n]) => `${ext}:${n}`).join(' ') || '无'
    lines.push(
      `Redis 键 ${p.redisKeys ?? 0} · 已处理档案 ${p.archives ?? 0}`,
      `${job.options?.dryRun ? '将导入' : '已导入'} ${p.imported ?? 0} · 已存在跳过 ${p.skippedExisting ?? 0} · 失败 ${p.failed ?? 0}`,
      ...Object.entries(p.skipReasons || {}).sort((x, y) => y[1] - x[1]).map(([why, n]) => `  已存在跳过 ${n} 个：${why}`),
      `文件缺失 ${p.missingFile ?? 0} · 路径前缀不匹配 ${p.pathMismatch ?? 0} · 非 zip 跳过 ${skippedExt}`,
      `封面：已复制 ${p.coverCopied ?? 0} · 没有 ${p.noCover ?? 0} · 无标题 ${p.noTitle ?? 0} · 无标签 ${p.noTags ?? 0} · 标签总数 ${p.totalTags ?? 0}`,
      `ID 抽样校验：${p.idCheck?.sampled ?? 0} 个，不一致 ${p.idCheck?.mismatched ?? 0}`,
    )
    const nu = p.nonUtf8
    if (nu?.total) {
      const enc = Object.entries(nu.byEncoding || {}).map(([k, n]) => `${k}:${n}`).join(' ') || '无'
      lines.push(`非 UTF-8 文件名（按字节访问）：共 ${nu.total} · 能找到 ${nu.found} · 仍缺失 ${nu.stillMissing} · 解码 ${enc} · 解不出 ${nu.undecodable} · 标题已替换 ${nu.titleReplaced}`)
      const order = (e) => `${e.encoding}${e.exists ? '' : '~'}`
      for (const e of [...(nu.examples || [])].sort((x, y) => order(x).localeCompare(order(y))).slice(0, 30)) lines.push(`  [${e.encoding}] ${e.exists ? '存在' : '缺失'} ${e.display}`)
    }
    if (p.namespaces?.length) lines.push(`标签命名空间分布：${p.namespaces.slice(0, 10).map((n) => `${n.namespace}:${n.count}`).join(' · ')}`)
    if (p.tagMapExamples?.length) lines.push(`tagMap 效果：`, ...p.tagMapExamples.slice(0, 6).map((e) => `  ${e.from}  →  ${e.to}`))
    for (const [name, list] of Object.entries(p.examples || {})) {
      if (list?.length) lines.push(`${name} 示例：`, ...list.slice(0, 5).map((entry) => `  ${entry}`))
    }
    for (const entry of p.idCheck?.mismatches || []) lines.push(`  ID 不一致：${entry}`)
  } else {
    lines.push(`扫描 ${p.scanned ?? 0} · ${job.options?.dryRun ? '将导入' : '导入'} ${p.imported ?? 0} · 已存在跳过 ${p.skipped ?? 0} · 失败 ${p.failed ?? 0}${p.limited ? ' · 已达限量' : ''}`)
    if (p.separate) {
      lines.push(`前 512000 字节相同（id 撞了）但不是同一个文件，当作独立条目${job.options?.dryRun ? '将导入' : '已导入'}：${p.separate} 个`)
      for (const e of (p.separateExamples || []).slice(0, 12)) {
        const d = e.diff
        lines.push(`  · ${e.file}`, `      和已有条目 ${e.conflictWith.slice(0, 8)}「${e.existingTitle || ''}」${e.existingOrigin ? `（${e.existingOrigin}）` : ''}撞 id：${e.because}${d ? `；页数 ${d.pages} / 已有 ${d.existingPages}；这个文件多 ${d.addedCount}${d.addedInThis?.length ? `（${d.addedInThis.join('、')}）` : ''}，已有的多 ${d.missingCount}${d.onlyInExisting?.length ? `（${d.onlyInExisting.join('、')}）` : ''}` : '；（读不出条目差异）'}`)
      }
      if ((p.separateExamples || []).length > 12) lines.push(`  …… 还有 ${p.separateExamples.length - 12} 条示例在任务报告里（job.report.separateExamples）`)
    }
    const reasons = Object.entries(p.skipReasons || {}).sort((x, y) => y[1] - x[1])
    if (reasons.length) {
      lines.push('跳过原因（同一个文件 / 内容相同的另一份，已经有条目）：', ...reasons.map(([why, n]) => `  ${n} 个：${why}`))
      for (const e of (p.skipExamples || []).slice(0, 12)) lines.push(`  · ${e.file}`, `      已有条目 ${e.id.slice(0, 8)}「${e.existingTitle || ''}」${e.existingOrigin ? `（${e.existingOrigin}）` : ''}→ ${e.existingPath || '(无路径)'}${e.size != null && e.existingSize ? `  大小 ${e.size} / 已有 ${e.existingSize}` : ''}`)
      if ((p.skipExamples || []).length > 12) lines.push(`  …… 还有 ${p.skipExamples.length - 12} 条示例在任务报告里（job.report.skipExamples）`)
    }
    for (const entry of (p.errors || []).slice(0, 5)) lines.push(`  失败：${entry.file}：${entry.error}`)
  }
  return lines.join('\n')
}

async function refreshArchiveJob() {
  const { job } = await api('/api/archive-gallery/job')
  els.archiveJobStatus.textContent = formatArchiveJob(job)
  els.archiveJobCancel.disabled = job?.status !== 'running'
  return job
}

function watchArchiveJob() {
  clearTimeout(archiveJobTimer)
  const tick = async () => {
    try {
      const job = await refreshArchiveJob()
      if (job?.status === 'running') {
        archiveJobTimer = setTimeout(tick, 2000)
      } else {
        await loadMediaImportItems().catch(() => {})
        await loadLibraryItems().catch(() => {})
      }
    } catch (error) {
      els.archiveJobStatus.textContent = `读取任务状态失败：${error.message}`
    }
  }
  tick()
}

els.archiveJobCancel?.addEventListener('click', async () => {
  try {
    await api('/api/archive-gallery/job/cancel', { method: 'POST' })
    await refreshArchiveJob()
  } catch (error) {
    alert(error.message)
  }
})

els.mediaImportSubmit.addEventListener('click', async () => {
  const type = els.mediaImportType.value || 'epub'
  const info = mediaImportTypeInfo[type] || { label: type, source: false }
  const profile = mediaImportProfiles[els.mediaImportProfile.value] || mediaImportProfiles.custom
  const files = [...(els.mediaImportFiles.files || [])]
  const sourcePath = els.mediaImportSourcePath.value.trim()
  if (!profile.noSource && !files.length && (!info.source || !sourcePath)) return alert(`请选择 ${info.label} 文件${info.source ? '或填写来源路径' : ''}`)
  if (!profile.batch && !els.mediaImportItem.value && !els.mediaImportTitle.value.trim()) return alert('请输入合集名称')
  try {
    setLoading(els.mediaImportSubmit, true)
    const form = new FormData()
    form.set('title', els.mediaImportTitle.value.trim())
    form.set('importProfile', els.mediaImportProfile.value)
    if (!profile.batch && els.mediaImportItem.value) form.set('itemId', els.mediaImportItem.value)
    if (sourcePath) form.set('sourcePath', sourcePath)
    const metadataActionIds = checkedTagScriptIds('media-import-tag-script')
    // batch 方案（RJ）以前不发这个字段，页面上勾什么都没用。现在一律发，
    // 服务端优先用它，只有字段缺失时才退回方案默认。
    if (metadataActionIds.length) form.set('metadataActionIds', metadataActionIds.join(','))
    for (const file of files) form.append('file', file)
    // 压缩包图集 / 迁移的参数在「导入方案配置」JSON 里：提交时把输入框当前内容一起发过去，不用先点保存
    if (profile.archiveJob || profile.configJson) {
      try {
        JSON.parse(els.mediaImportProfileConfig.value || '{}')
      } catch (error) {
        return alert(`导入方案配置不是合法的 JSON：${error.message}`)
      }
      form.set('profileOptions', els.mediaImportProfileConfig.value || '{}')
    }
    const result = await apiForm(`/api/library/items?type=${encodeURIComponent(type)}`, form)
    // 后台任务（路径导入 / 迁移）：只返回任务，进度在面板里看
    if (result.job) {
      watchArchiveJob()
      return
    }
    const importedItems = Array.isArray(result.items) ? result.items : [result]
    const item = importedItems[0]
    els.mediaImportFiles.value = ''
    if (sourcePath) els.mediaImportSourcePath.value = ''
    await loadMediaImportItems()
    if (!profile.batch && item) {
      els.mediaImportItem.value = item.itemId
      els.mediaImportTitle.value = item.title
    }
    updateMediaImportMeta()
    if (item && els.libraryType.value !== item.type && els.libraryType.value !== 'all') els.libraryType.value = 'all'
    await loadLibraryItems()
    if (item) await selectLibraryItem(item.type, item.itemId)
    showView('library-view')
    if (result.report && profile.type === 'gal') {
      const r = result.report
      alert(`Gal 导入完成：新建 ${r.imported}，更新 ${r.updated}。${r.warnings?.length ? `\n提示：${r.warnings.join('\n')}` : '\n导入后会自动运行页面上勾的元数据脚本（默认 gal-layout）探测目录结构、挑封面（在任务列表/元数据脚本里能看到）。'}${r.errors?.length ? `\n${r.errors.map((e) => `${e.dir || ''}: ${e.error}`).join('\n')}` : ''}`)
    } else if (profile.batch) alert(`已导入 ${importedItems.length} 个${profile.type === 'archive' ? '压缩包图集' : ' RJ 媒体'}`)
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.mediaImportSubmit, false)
  }
})
// 沉浸按钮服务全部四种内容：epub 分页、图集滚动、音视频播放。按类型分流。
function galleryImmersiveOptions(remember) {
  return {
    view: els.mediaViewerView,
    content: els.mediaReaderContent,
    toggle: els.mediaImmersive,
    kind: 'images',
    remember,
    chapter: {
      // EPUB 的图片集是书内的一个 section，章号要按 section 走；
      // 媒体库图集没有 section，才按 unit 走（显示「第几个 unit / 共几个」）
      label: () => (currentMediaReader?.section
        ? `${currentMediaReader.section.index + 1} / ${currentMediaReader.sections?.length || 1}`
        : `${Number(currentMediaReader?.unit?.index || 0) + 1} / ${currentLibraryUnits.length}`),
      canPrev: () => Boolean(mediaStepTarget('prev')),
      canNext: () => Boolean(mediaStepTarget('next')),
      prev: () => { mediaStepTarget('prev')?.() },
      next: () => { mediaStepTarget('next')?.() },
      back: () => els.mediaReaderBack?.click(),
    },
  }
}

els.mediaImmersive?.addEventListener('click', () => {
  const type = currentMediaReader?.type
  if (type === 'audio' || type === 'video') {
    currentStreamImmersiveToggle?.(!els.mediaViewerView.classList.contains('stream-page-fullscreen'))
    return
  }
  if (type === 'images') {
    enterGalleryImmersive(galleryImmersiveOptions(true))
    return
  }
  if (type === 'gal') {
    toggleGalImmersive()
    return
  }
  enterEpubImmersive({ remember: true })
})
els.mediaWidthAdjust?.addEventListener('click', toggleWidthAdjust)
// 从 URL 直接落在阅读器上的标签页，媒体库页从没加载过（列表是空的）。第一次"返回"借用
// 目标 tab 自己的点击处理器把它加载出来，效果和用户手点那个 tab 完全一样。普通标签页
// 不走这条：它的媒体库页早就加载好了，重载会丢掉滚动位置。
let readerTabNeedsLibraryLoad = Boolean(bootMediaRoute)
function returnFromMedia() {
  // 新标签页打开的阅读器：返回 = 关掉这个标签页（沉浸里的返回最终也走这里）。
  // window.close() 只对脚本开的标签页有效，被浏览器拒绝时标签页还在，退回下面「回到媒体库页」的老行为。
  if (mediaTabIsNew && appConfig?.mediaCloseNewTabOnBack !== false) {
    window.close()
    setTimeout(goBackToLibrary, 200)   // 能关的话这行根本跑不到
    return
  }
  goBackToLibrary()
}
els.mediaReaderBack.addEventListener('click', returnFromMedia)

function goBackToLibrary() {
  const target = mediaReturnView || 'library-view'
  if (readerTabNeedsLibraryLoad) {
    readerTabNeedsLibraryLoad = false
    const tab = els.tabs.find((candidate) => candidate.dataset.view === target)
    if (tab) { tab.click(); return }
  }
  showView(target)
}
// 阅读器导航（上一章/下一章/目录/翻页）作用在当前会话上，归属必须跟着会话走
function openUnitInSession(unitId, sectionId = '', extra = {}) {
  return openMediaUnit(unitId, sectionId, { ...extra, owner: readerOwner(currentMediaReader) })
}

els.mediaReaderPrev.addEventListener('click', () => {
  const target = currentMediaReader?.navigation?.prev
  if (target) { openUnitInSession(target.unitId); return }
  if (currentMediaReader?.type === 'gal') mediaStepTarget('prev')?.()
})
els.mediaReaderNext.addEventListener('click', () => {
  const target = currentMediaReader?.navigation?.next
  if (target) { openUnitInSession(target.unitId); return }
  if (currentMediaReader?.type === 'gal') mediaStepTarget('next')?.()
})
els.mediaSectionSelect.addEventListener('change', () => {
  if (currentMediaReader?.unit?.unitId && els.mediaSectionSelect.value) {
    openUnitInSession(currentMediaReader.unit.unitId, els.mediaSectionSelect.value)
  }
})
els.mediaReaderTheme.addEventListener('change', () => {
  localStorage.setItem('copymanga.mediaReaderTheme', els.mediaReaderTheme.value)
  applyMediaReaderTheme()
  // 换主题会整章重新渲染：html 阅读器带上当前阅读比例，不然会跳回本章第一页
  if (currentMediaReader) renderMediaReader(currentMediaReader, currentMediaReader.type === 'html' && mediaPageCount > 1 ? { resumeRatio: mediaPageIndex / (mediaPageCount - 1) } : {})
})
els.configSiteTheme.addEventListener('change', () => {
  applySiteTheme(els.configSiteTheme.value)
})
document.addEventListener('click', (event) => {
  const toggle = event.target.closest?.('.tag-toggle')
  if (toggle) {
    event.preventDefault()
    event.stopPropagation()
    const list = toggle.closest('.tag-list')
    const collapsed = list?.dataset.collapsed !== '0'
    if (list) {
      list.dataset.collapsed = collapsed ? '0' : '1'
      list.classList.toggle('tag-list-collapsed', !collapsed)
      toggle.textContent = collapsed ? '收起' : `+${toggle.dataset.more || 0}`
    }
    return
  }
  const pill = event.target.closest?.('.tag-pill[data-tag]')
  if (!pill) return
  event.stopPropagation()
  const tagQuery = `tag:"${String(pill.dataset.tag || '').replace(/"/g, '\\"')}"`
  // 点标签（搜索）用新标签页：Ctrl/⌘ 点击一律；否则看配置里按「标签所在条目的媒体类型」勾选的那份。
  // window.open 必须在点击处理器里同步调用，所以决定和打开都在这里。
  if (shouldOpenTagSearchInNewTab(event, pill.closest('[data-kind]')?.dataset.kind || '', pill.closest('[data-profile]')?.dataset.profile || '')) {
    openLibraryRouteInNewTab({ ...currentLibrarySearchPresetFields(), tagSearch: tagQuery })
    return
  }
  showView('library-view')
  els.libraryTagSearch.value = tagQuery
  libraryPage = 1
  loadLibraryItems().catch((error) => alert(error.message))
}, true)
els.mediaPagePrev.addEventListener('click', () => setMediaPage(mediaPageIndex - 1))
els.mediaPageNext.addEventListener('click', () => {
  if (currentMediaReader?.type === 'html' && mediaPageIndex < mediaPageCount - 1) {
    setMediaPage(mediaPageIndex + 1)
    return
  }
  const sectionTarget = currentMediaReader?.sectionNavigation?.next
  if (sectionTarget) {
    openUnitInSession(currentMediaReader.unit.unitId, sectionTarget.sectionId)
    return
  }
  const target = currentMediaReader?.navigation?.next
  if (target) openUnitInSession(target.unitId)
})
window.addEventListener('resize', () => {
  if (currentMediaReader?.type === 'html' && document.querySelector('#media-viewer-view')?.classList.contains('active')) {
    layoutMediaPages()
  }
})
els.downloadedUpdate.addEventListener('click', async () => {
  try {
    setLoading(els.downloadedUpdate, true)
    const data = await api('/api/downloaded/update', {
      method: 'POST',
      body: JSON.stringify({
        token: els.token.value.trim(),
        scope: els.downloadedUpdateScope.value,
      }),
    })
    renderInventoryUpdate(data)
  } catch (error) {
    alert(error.message)
  } finally {
    if (inventoryUpdate?.status !== 'running') setLoading(els.downloadedUpdate, false)
  }
})
els.downloadedImageCheck.addEventListener('click', async () => {
  try {
    setLoading(els.downloadedImageCheck, true)
    const data = await api('/api/image-check/inventory', { method: 'POST', body: '{}' })
    els.downloadedImageCheck.dataset.text ||= '检查图片'
    els.downloadedImageCheck.textContent = `检查中 ${data.summary?.queued || data.queued?.length || 0}`
    await loadDownloaded()
  } catch (error) {
    alert(error.message)
  } finally {
    setTimeout(() => {
      els.downloadedImageCheck.disabled = false
      els.downloadedImageCheck.textContent = els.downloadedImageCheck.dataset.text || '检查图片'
    }, 800)
  }
})
els.viewerRefresh.addEventListener('click', () => {
  if (viewerState) openChapterViewer(viewerState)
})
els.viewerPrev.addEventListener('click', () => openAdjacentViewer('prev'))
// 顶栏各页复用阅读器的返回；图片浏览保留原返回目标，新标签页统一走关闭开关。
// 沉浸态下顶栏贴上边缘才会滑出，但它确实够得到，比 chapter-head 里那个强。
els.globalBack?.addEventListener('click', () => {
  const active = els.views.find((view) => view.classList.contains('active'))?.id
  if (active === 'viewer-view' && !(mediaTabIsNew && appConfig?.mediaCloseNewTabOnBack !== false)) els.viewerBack?.click()
  else returnFromMedia()
})
els.viewerNext.addEventListener('click', () => openAdjacentViewer('next'))
// 图片浏览 tab 没有整本的章节表（navigation 只给 prev/next），所以 toc: false
function viewerImmersiveOptions(remember) {
  return {
    view: els.viewerView,
    content: els.viewerImages,
    toggle: els.viewerImmersive,
    kind: 'viewer',
    remember,
    chapter: {
      toc: false,
      label: () => viewerState?.title || '',
      canPrev: () => Boolean(viewerState?.navigation?.prev),
      canNext: () => Boolean(viewerState?.navigation?.next),
      prev: () => openAdjacentViewer('prev'),
      next: () => openAdjacentViewer('next'),
      back: () => els.viewerBack?.click(),
    },
  }
}

els.viewerWidthAdjust?.addEventListener('click', () => {
  toggleImageWidthAdjust({ scroller: els.viewerImages, buttons: [els.viewerWidthAdjust] })
})
els.viewerImmersive?.addEventListener('click', () => {
  enterGalleryImmersive(viewerImmersiveOptions(true))
})
els.viewerBack.addEventListener('click', () => {
  showView(viewerState?.returnView || viewerReturnView || 'search-view')
})
els.taskSearch.addEventListener('input', renderTaskList)
els.taskStatusFilter.addEventListener('change', renderTaskList)
els.taskClearCompleted.addEventListener('click', async () => {
  try {
    setLoading(els.taskClearCompleted, true)
    await api('/api/jobs/clear-completed', { method: 'POST', body: '{}' })
    jobs = jobs.filter((job) => job.status !== 'completed')
    renderJobs()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.taskClearCompleted, false)
  }
})
// 右侧面板上半部分（标题/标签输入/脚本列表/执行按钮）折叠起来，把高度让给章节列表。
// 折叠时标题和这个按钮本身要留着：全收掉就没有展开的入口了，而标题是唯一能确认
// 「当前看的是哪个条目」的东西。状态记进 localStorage，和侧栏折叠同一套做法。
function applyLibraryDetailCollapsed(collapsed) {
  if (!els.libraryDetailPanel || !els.libraryDetailToggle) return
  els.libraryDetailPanel.classList.toggle('detail-collapsed', collapsed)
  els.libraryDetailToggle.textContent = collapsed ? '⌄' : '⌃'
  els.libraryDetailToggle.title = collapsed ? '展开上方操作区' : '收起上方操作区，只看章节列表'
  els.libraryDetailToggle.setAttribute('aria-expanded', String(!collapsed))
}

applyLibraryDetailCollapsed(localStorage.getItem('copymanga.libraryDetailCollapsed') === '1')

els.libraryDetailToggle?.addEventListener('click', () => {
  const collapsed = !els.libraryDetailPanel.classList.contains('detail-collapsed')
  applyLibraryDetailCollapsed(collapsed)
  localStorage.setItem('copymanga.libraryDetailCollapsed', collapsed ? '1' : '0')
})

// 详情浮动模式下，选中媒体（点卡片 / 点「目录」）就把浮动框弹出来；停靠模式什么都不做
function openLibraryFloat() {
  if (document.querySelector('#library-view')?.classList.contains('detail-float')) els.libraryDetailPanel?.classList.add('float-open')
}
// Gal 页面级头部（标题 + 沉浸 / 上一章 / 返回…）在底部：窄屏整页滚动时它粘在视口底部，列表的固定条要让出它的高度，量出来放进 --gal-foot
{
  const mediaView = document.querySelector('#media-viewer-view')
  const mediaHead = mediaView?.querySelector('.chapter-head')
  if (mediaHead && typeof ResizeObserver === 'function') {
    new ResizeObserver(() => mediaView.style.setProperty('--gal-foot', `${Math.ceil(mediaHead.getBoundingClientRect().height)}px`)).observe(mediaHead)
  }
}
// ---- 左右边沿的收缩箭头 ----
// 左：完全隐藏左侧任务栏（再点显示回原来的收缩/展开状态）；右（只在媒体库里）：详情停靠 ↔ 浮动，浮动时点媒体才弹出。箭头沿边沿上下拖动，位置记在 localStorage
{
  const edgeLeft = document.querySelector('#edge-left')
  const edgeRight = document.querySelector('#edge-right')
  const libraryView = document.querySelector('#library-view')
  const panel = els.libraryDetailPanel
  const store = (key, value) => { try { localStorage.setItem(key, value) } catch { /* 存不了就算了 */ } }
  const load = (key, fallback) => { try { const v = localStorage.getItem(key); return v === null ? fallback : v } catch { return fallback } }
  const setLeft = (hidden) => {
    els.app.classList.toggle('sidebar-hidden', hidden)
    if (edgeLeft) { edgeLeft.textContent = hidden ? '›' : '‹'; edgeLeft.title = hidden ? '显示左侧任务栏' : '隐藏左侧任务栏（可上下拖动位置）' }
    store('copymanga.sidebarHidden', hidden ? '1' : '0')
  }
  const setFloat = (floating) => {
    libraryView?.classList.toggle('detail-float', floating)
    if (!floating) panel?.classList.remove('float-open')
    if (edgeRight) { edgeRight.textContent = floating ? '‹' : '›'; edgeRight.title = floating ? '右侧详情：恢复停靠' : '右侧详情：改成浮动（点媒体才弹出）' }
    store('copymanga.detailFloat', floating ? '1' : '0')
  }
  const draggable = (handle, key, onClick) => {
    if (!handle) return
    const top = Math.max(2, Math.min(95, Number(load(key, '45')) || 45))
    handle.style.top = `${top}%`
    let startY = 0
    let startTop = 0
    let moved = false
    handle.addEventListener('pointerdown', (event) => {
      handle.setPointerCapture(event.pointerId)
      startY = event.clientY
      startTop = handle.getBoundingClientRect().top
      moved = false
    })
    handle.addEventListener('pointermove', (event) => {
      if (!handle.hasPointerCapture(event.pointerId)) return
      if (Math.abs(event.clientY - startY) > 4) moved = true
      if (!moved) return
      handle.classList.add('dragging')
      const y = Math.max(0, Math.min(window.innerHeight - handle.offsetHeight, startTop + event.clientY - startY))
      handle.style.top = `${(y / window.innerHeight) * 100}%`
    })
    const end = (event) => {
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId)
      handle.classList.remove('dragging')
      if (moved) store(key, String(parseFloat(handle.style.top)))
      else if (event.type === 'pointerup') onClick()
      moved = false
    }
    handle.addEventListener('pointerup', end)
    handle.addEventListener('pointercancel', end)
    // 键盘：回车 / 空格触发 click（pointer 事件不管键盘）
    handle.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClick() } })
  }
  draggable(edgeLeft, 'copymanga.edgeLeftTop', () => setLeft(!els.app.classList.contains('sidebar-hidden')))
  draggable(edgeRight, 'copymanga.edgeRightTop', () => setFloat(!libraryView.classList.contains('detail-float')))
  setLeft(load('copymanga.sidebarHidden', '1') === '1')
  setFloat(load('copymanga.detailFloat', '0') === '1')
  document.querySelector('#library-detail-close')?.addEventListener('click', () => panel.classList.remove('float-open'))
  // 浮动详情开着时，点它外面的任何地方就收回（不拦截这次点击：点的是被盖住的卡片就照常点到它）；点箭头不算，它自己会切换模式
  document.addEventListener('pointerdown', (event) => {
    if (!panel?.classList.contains('float-open')) return
    if (event.target.closest?.('#library-detail-panel, .edge-handle')) return
    panel.classList.remove('float-open')
  }, true)
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && panel?.classList.contains('float-open') && !event.target.closest?.('input, textarea, select')) panel.classList.remove('float-open')
  })
}
els.sidebarToggle.addEventListener('click', () => {
  const collapsed = !els.app.classList.contains('sidebar-collapsed')
  els.app.classList.toggle('sidebar-collapsed', collapsed)
  els.sidebarToggle.textContent = collapsed ? '›' : '‹'
  els.sidebarToggle.title = collapsed ? '展开任务栏' : '收缩任务栏'
  localStorage.setItem('copymanga.sidebarCollapsed', collapsed ? '1' : '0')
})
// 「检查规则」：只看语法，不用挑书——有效几条、有没有兜底、哪一行写错了
els.configEpubTtsFlagCheck?.addEventListener('click', async () => {
  const out = els.configEpubTtsFlagResult
  try {
    const rules = parseEpubTtsRules(els.configEpubTtsRules.value)
    const res = await fetch('/api/epub/tts-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: [], ttsRules: rules }),
    })
    const flag = (await res.json()).flag
    const lines = [`有效规则 ${flag.ruleCount} 条${flag.fallback ? `，兜底 flag：${flag.fallback}` : '，没有兜底规则'}`]
    for (const entry of flag.flags) {
      const p = entry.params
      lines.push(`  ${entry.flag}：参考音频 ${p.promptAudio || '（默认）'}，文字稿 ${p.promptText ? '有' : '无'}，语言 ${p.textLanguage || 'auto'}/${p.promptLanguage || 'auto'}`)
    }
    for (const error of flag.errors) lines.push(`第 ${error.index} 条无效，已忽略：${error.error}`)
    out.textContent = lines.join('\n')
  } catch (error) {
    out.textContent = `检查失败：${error.message}`
  }
})
// 「试一试」：用文本框里还没保存的规则，看一句话实际会发给 TTS 什么（—— = 没有可读内容，会被跳过）
els.configEpubTtsPreviewRun.addEventListener('click', async () => {
  const text = els.configEpubTtsPreviewInput.value
  const out = els.configEpubTtsPreviewResult
  if (!text.trim()) { out.textContent = ''; return }
  try {
    const res = await fetch('/api/epub/tts-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts: text.split(/\r?\n/).filter((line) => line.length), rules: els.configEpubTtsReplacements.value }),
    })
    const data = await res.json()
    const lines = (data.items || []).map((item) => `${item.text}  →  ${item.spoken === null ? '（没有可读内容，跳过）' : item.spoken}`)
    for (const error of data.errors || []) lines.push(`规则第 ${error.line} 行无效，已忽略：${error.error}`)
    out.textContent = lines.join('\n')
  } catch (error) {
    out.textContent = `预览失败：${error.message}`
  }
})
// 朗读规则文本框（JSON 数组）：一条规则一行；写错了明确报错，不保存
function formatEpubTtsRules(rules) {
  const list = Array.isArray(rules) ? rules : []
  return list.length ? `[\n${list.map((rule) => `  ${JSON.stringify(rule)}`).join(',\n')}\n]` : '[]'
}
function parseEpubTtsRules(text) {
  const raw = String(text || '').trim()
  if (!raw) return []
  let parsed
  try { parsed = JSON.parse(raw) } catch (error) { throw new Error(`「朗读规则」不是合法的 JSON：${error.message}`) }
  if (!Array.isArray(parsed)) throw new Error('「朗读规则」必须是 JSON 数组，例如 [{"match":"@kana","flag":"ja"}]')
  return parsed
}
document.querySelector('#config-direct-open-add').addEventListener('click', () => {
  try {
    const rules = parseNewTabRules(els.configLibraryDirectOpenRules.value, '直接进浏览')
    const rule = {}
    const profile = document.querySelector('#config-direct-open-pick-profile').value
    const kind = document.querySelector('#config-direct-open-pick-kind').value
    const below = Math.floor(Number(document.querySelector('#config-direct-open-pick-below').value))
    if (profile) rule.profile = profile
    if (kind) rule.kind = kind
    if (!Number.isFinite(below) || below < 1) { alert('单元数上限要填 ≥ 1 的整数'); return }
    rule.unitsBelow = below
    if (!rules.some((r) => r && r.profile === rule.profile && r.kind === rule.kind && r.unitsBelow === rule.unitsBelow)) rules.push(rule)
    els.configLibraryDirectOpenRules.value = formatNewTabRules(rules)
  } catch (error) { alert(error.message) }
})
els.configMediaNewTabAdd.addEventListener('click', () => {
  try { addNewTabRule(els.configMediaNewTabRules, document.querySelector('#config-media-new-tab-pick-profile'), document.querySelector('#config-media-new-tab-pick-kind'), '打开媒体') } catch (error) { alert(error.message) }
})
els.configTagSearchNewTabAdd.addEventListener('click', () => {
  try { addNewTabRule(els.configTagSearchNewTabRules, document.querySelector('#config-tag-search-new-tab-pick-profile'), document.querySelector('#config-tag-search-new-tab-pick-kind'), '点标签') } catch (error) { alert(error.message) }
})
els.configSave.addEventListener('click', async () => {
  try {
    // 规则 JSON 写错了就明确报错、不保存（不能悄悄当成空，把已有的规则清掉）
    const directOpenRules = parseNewTabRules(els.configLibraryDirectOpenRules.value, '直接进浏览')
    const newTabRules = { media: parseNewTabRules(els.configMediaNewTabRules.value, '打开媒体'), tagSearch: parseNewTabRules(els.configTagSearchNewTabRules.value, '点标签') }
    const epubTtsRules = parseEpubTtsRules(els.configEpubTtsRules.value)
    const galTtsRules = (() => { const raw = els.configGalTtsRules.value.trim(); if (!raw) return []; let v; try { v = JSON.parse(raw) } catch (error) { throw new Error(`「Gal 朗读规则」不是合法的 JSON：${error.message}`) } if (!Array.isArray(v)) throw new Error('「Gal 朗读规则」必须是 JSON 数组'); return v })()
    setLoading(els.configSave, true)
    els.token.value = els.configToken.value.trim()
    localStorage.setItem('copymanga.token', els.token.value)
    await api('/api/config', {
      method: 'POST',
      body: JSON.stringify({
        token: els.configToken.value.trim(),
        metadataDir: els.configMetadataDir.value,
        downloadFormat: els.configDownloadFormat.value,
        enablePickedComicSyncGuard: els.configEnablePickedSyncGuard.checked,
        comicDirFmt: els.configComicDirFmt.value,
        chapterDirFmt: els.configChapterDirFmt.value,
        apiDomainMode: els.configApiDomainMode.value,
        customApiDomain: els.configCustomApiDomain.value,
        enableFileLogger: els.configEnableFileLogger.checked,
        chapterConcurrency: Number(els.configChapterConcurrency.value),
        chapterDownloadIntervalSec: Number(els.configChapterDownloadIntervalSec.value),
        jobPollIntervalMs: Number(els.configJobPollIntervalMs.value),
        imgConcurrency: Number(els.configImgConcurrency.value),
        imgDownloadIntervalSec: Number(els.configImgDownloadIntervalSec.value),
        viewerImageBatchSize: Number(els.configViewerImageBatchSize.value),
        siteTheme: els.configSiteTheme.value,
        readColor: els.configReadColor.value,
        unreadColor: els.configUnreadColor.value,
        updateDownloadedComicsIntervalSec: Number(els.configUpdateDownloadedComicsIntervalSec.value),
        mediaStreamApiBase: els.configMediaStreamApiBase.value,
        mediaManagedBasePath: els.configMediaManagedBasePath.value,
        mediaStreamBasePath: els.configMediaStreamBasePath.value,
        mediaImportSourceRoots: els.configMediaImportSourceRoots.value,
        textSectionChars: Number(els.configTextSectionChars.value) || 0,
        epubTtsApiBase: els.configEpubTtsApiBase.value,
        epubTtsSpeakerAudio: els.configEpubTtsSpeakerAudio.value,
        epubTtsPromptAudio: els.configEpubTtsPromptAudio.value,
        epubTtsPromptText: els.configEpubTtsPromptText.value,
        epubTtsVoice: els.configEpubTtsVoice.value,
        epubTtsGptModel: els.configEpubTtsGptModel.value,
        epubTtsSovitsModel: els.configEpubTtsSovitsModel.value,
        epubTtsTextLanguage: els.configEpubTtsTextLanguage.value,
        epubTtsPromptLanguage: els.configEpubTtsPromptLanguage.value,
        epubTtsTextReplacements: els.configEpubTtsReplacements.value,
        epubTtsRules: epubTtsRules,
        epubTtsMaxConcurrency: Number(els.configEpubTtsMaxConcurrency.value),
        epubTtsBatchMaxSentences: Number(els.configEpubTtsBatchMaxSentences.value),
        epubTtsBatchMaxChars: Number(els.configEpubTtsBatchMaxChars.value),
        galTtsEnabled: els.configGalTtsEnabled.checked,
        galTtsRules,
        galTtsLookahead: Number(els.configGalTtsLookahead.value),
        galTranslateEnabled: els.configGalTranslateEnabled.checked,
        galTranslateApiBase: els.configGalTranslateApiBase.value,
        galTranslateApiKey: els.configGalTranslateApiKey.value,
        galTranslateModel: els.configGalTranslateModel.value,
        galTranslateSourceLanguage: els.configGalTranslateSource.value,
        galTranslateTargetLanguage: els.configGalTranslateTarget.value,
        galTranslatePrompt: els.configGalTranslatePrompt.value,
        galTranslateColor: els.configGalTranslateColor.value.trim(),
        galTranslateBatchSize: Number(els.configGalTranslateBatch.value),
        galTranslateContextSize: Number(els.configGalTranslateContext.value),
        galTranslateMaxConcurrency: Number(els.configGalTranslateConcurrency.value),
        galTranslateLookahead: Number(els.configGalTranslateLookahead.value),
        galTranslateTimeoutMs: Number(els.configGalTranslateTimeout.value),
        galTranslateRetryCount: Number(els.configGalTranslateRetry.value),
        mediaSubtitleExtensions: els.configMediaSubtitleExtensions.value,
        libraryDirectOpenRules: directOpenRules,
        mediaOpenInNewTabRules: newTabRules.media,
        tagSearchOpenInNewTabRules: newTabRules.tagSearch,
        mediaCloseNewTabOnBack: els.configMediaCloseNewTabOnBack.checked,
        libraryThumbFirstBatch: els.configLibraryThumbFirstBatch.value,
        libraryThumbBatch: els.configLibraryThumbBatch.value,
        libraryThumbConcurrency: els.configLibraryThumbConcurrency.value,
        libraryThumbConcurrencyHidden: els.configLibraryThumbConcurrencyHidden.value,
        threadPoolSize: els.configThreadPoolSize.value,
        archiveCacheDir: els.configArchiveCacheDir.value,
        // 预构建索引地址留空有意义（= 改用官方 dump），原样传；其它留空服务端用默认值
        vndbIndexUrl: els.configVndbIndexUrl.value.trim(),
        vndbDumpUrl: els.configVndbDumpUrl.value,
        vndbDumpDir: els.configVndbDumpDir.value,
        anidbDumpUrl: els.configAnidbDumpUrl.value,
        anidbDumpDir: els.configAnidbDumpDir.value,
        exportDir: els.configExportDir.value,
        exportDirFmt: els.configExportDirFmt.value,
        mergePdfFmt: els.configMergePdfFmt.value,
        createPdfConcurrency: Number(els.configCreatePdfConcurrency.value),
        enableMergePdf: els.configEnableMergePdf.checked,
        exportSkipMode: els.configExportSkipMode.value,
      }),
    })
    await loadConfig()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.configSave, false)
  }
})
els.retryFailed.addEventListener('click', async () => {
  try {
    setLoading(els.retryFailed, true)
    const data = await api('/api/jobs/retry-failed', { method: 'POST', body: '{}' })
    const retried = data.retried || []
    const superseded = data.superseded || []
    const changedJobs = [...retried, ...superseded]
    const changedIds = new Set(changedJobs.map((job) => job.id))
    jobs = [...changedJobs, ...jobs.filter((job) => !changedIds.has(job.id))]
    renderJobs()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.retryFailed, false)
  }
})
els.clearActive.addEventListener('click', async () => {
  try {
    setLoading(els.clearActive, true)
    await api('/api/jobs/clear-active', { method: 'POST', body: '{}' })
    jobs = jobs.filter((job) => job.status === 'completed')
    renderJobs()
  } catch (error) {
    alert(error.message)
  } finally {
    setLoading(els.clearActive, false)
  }
})

els.keyword.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') els.search.click()
})

els.download.addEventListener('click', async () => {
  const chapterUuids = [...els.chapters.querySelectorAll('input[type="checkbox"]:checked')].map((item) => item.value)
  await createDownload(chapterUuids, [els.download, els.downloadAll])
})

els.downloadAll.addEventListener('click', async () => {
  const checkboxes = [...els.chapters.querySelectorAll('input[type="checkbox"]:not(:disabled)')]
  for (const checkbox of checkboxes) checkbox.checked = true
  await createDownload(checkboxes.map((item) => item.value), [els.download, els.downloadAll])
})

els.discoverDownload.addEventListener('click', async () => {
  const chapterUuids = [...els.discoverChapters.querySelectorAll('input[type="checkbox"]:checked')].map((item) => item.value)
  await createDownload(chapterUuids, [els.discoverDownload, els.discoverDownloadAll])
})

els.discoverDownloadAll.addEventListener('click', async () => {
  const checkboxes = [...els.discoverChapters.querySelectorAll('input[type="checkbox"]:not(:disabled)')]
  for (const checkbox of checkboxes) checkbox.checked = true
  await createDownload(checkboxes.map((item) => item.value), [els.discoverDownload, els.discoverDownloadAll])
})

async function createDownload(chapterUuids, buttons, options = {}) {
  if (chapterUuids.length === 0) return alert('请先勾选章节')
  try {
    for (const button of buttons) setLoading(button, true)
    const data = await api('/api/download', {
      method: 'POST',
      body: JSON.stringify({
        comicPathWord: options.comicPathWord || currentComicPathWord,
        chapterUuids,
        token: els.token.value.trim(),
        force: options.force === true,
      }),
    })
    const createdJobs = data.jobs || [data]
    const createdIds = new Set(createdJobs.map((job) => job.id))
    jobs = [...createdJobs, ...jobs.filter((item) => !createdIds.has(item.id))]
    renderJobs()
  } catch (error) {
    alert(error.message)
  } finally {
    for (const button of buttons) setLoading(button, false)
  }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  })[char])
}

function formatBytes(value) {
  const bytes = Number(value || 0)
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let size = bytes
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  const digits = size >= 100 || index === 0 ? 0 : size >= 10 ? 1 : 2
  return `${size.toFixed(digits)} ${units[index]}`
}

function formatShortDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value || '')
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function formatMinuteDate(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value || '')
  const year = String(date.getFullYear()).slice(-2)
  return `${year}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

// deferred：图片地址放在 data-src，由 ThumbLoader 分批 / 限并发地请求（媒体库列表页用；别处照旧 loading=lazy）
function renderCover(src, alt, { deferred = false } = {}) {
  if (!src) return '<div class="cover placeholder"></div>'
  if (deferred) return `<img class="cover" data-src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />`
  return `<img class="cover" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" />`
}

function renderUnitThumb(src, alt) {
  if (!src) return '<span class="unit-thumb placeholder"></span>'
  return `<img class="unit-thumb" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" />`
}

// 任务快照：侧栏的任务列表用。点标签开出来的媒体库搜索页（tab=new）是只读页，不要（离开媒体库去别的视图时才启动后台同步，那时会补）
if (!libraryTabIsNew) {
  api('/api/jobs').then((data) => {
    jobs = data
    renderJobs()
  })
}

async function syncJobs() {
  const previousCompleted = new Set(jobs.filter((job) => job.status === 'completed').map((job) => job.id))
  jobs = await api('/api/jobs')
  renderJobs()
  const hasNewCompletion = jobs.some((job) => job.status === 'completed' && !previousCompleted.has(job.id))
  if (hasNewCompletion) {
    await refreshDownloadedState()
    if (currentComicPathWord) await loadComic(currentComicPathWord, currentComicTarget)
    scheduleDownloadedRefreshIfActive()
  }
}

// 后台同步 = 实时事件流（EventSource /api/events）+ 任务兜底轮询 + 首屏用的几个全局状态。
// 它们只服务于漫画下载那一侧：/api/events 推的是 job/jobDelete（下载任务进度）、
// imageCheck（本地漫画图片检查）、inventoryUpdate（本地库存更新），媒体库阅读器一个都用不上。
// 原来是模块加载时无条件执行；改成函数，从 URL 直接落在阅读器上的标签页（见 bootMediaRoute）
// 启动时不跑，等它离开阅读器去别的页面时（showView）才启动。开很多个阅读器标签页时，
// 每个都开一条 SSE 长连接 + 5 秒轮询纯属浪费，而且 HTTP/1.1 下浏览器对同一主机只给约 6 个
// 并发连接，长连接占满会拖慢别的请求。幂等：重复调用是空操作。
// 服务端推过来的事件（SSE 里的 job / jobDelete / imageCheck / inventoryUpdate）怎么处理。
// 拿到事件的可能是自己开的 SSE，也可能是别的标签页转发过来的（见 startEventStream）。
function handleServerEvent(type, data) {
  if (type === 'job') {
    const job = data
    jobs = [job, ...jobs.filter((item) => item.id !== job.id)]
    renderJobs()
    if (job.status === 'completed') {
      refreshDownloadedState().then(() => {
        if (currentComicPathWord === job.comicPathWord) loadComic(currentComicPathWord, currentComicTarget)
        scheduleDownloadedRefreshIfActive()
      })
    }
  } else if (type === 'jobDelete') {
    jobs = jobs.filter((job) => job.id !== data.id)
    renderJobs()
  } else if (type === 'imageCheck') {
    const job = data
    if (job.status === 'completed' || job.status === 'failed') {
      refreshDownloadedState().then(() => {
        scheduleDownloadedRefreshIfActive()
        if (currentDownloadedComicPathWord === job.comicPathWord) {
          loadDownloadedComic(job.comicPathWord).catch(() => {})
        }
      }).catch(() => {})
    }
  } else if (type === 'inventoryUpdate') {
    renderInventoryUpdate(data)
    if (data.status === 'completed') {
      scheduleDownloadedRefreshIfActive(0)
    }
  }
}

// 一个浏览器只开一条 SSE：同一个浏览器里开的所有标签页共用。
// 为什么：HTTP/1.1 下浏览器对同一个主机最多同时 6 个连接，而 SSE 是永远不结束的长连接——每个标签页各开一条，
// 开到第 6 个页面时 6 个名额全被 SSE 占满，所有页面的所有请求（包括第 6 个页面自己的首屏数据、点标签搜索）都排不上队，表现就是整体卡死。
// 做法：用 Web Locks 选一个「组长」标签页，只有它开 SSE，收到的事件用 BroadcastChannel 转发给别的标签页；组长标签页关了，锁释放，下一个标签页自动接班。
// 浏览器不支持 Web Locks / BroadcastChannel 时退回「每个标签页各开一条，但标签页在后台时关掉」。
const SSE_EVENT_TYPES = ['job', 'jobDelete', 'imageCheck', 'inventoryUpdate']
function startEventStream() {
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('copymanga-server-events') : null
  const connect = () => {
    const events = new EventSource('/api/events')
    events.addEventListener('open', () => {
      syncJobs().catch(() => {})
      channel?.postMessage({ kind: 'open' })
    })
    for (const type of SSE_EVENT_TYPES) {
      events.addEventListener(type, (event) => {
        const data = JSON.parse(event.data)
        handleServerEvent(type, data)
        channel?.postMessage({ kind: 'event', type, data })
      })
    }
    return events
  }
  if (channel && navigator.locks?.request) {
    channel.addEventListener('message', (message) => {
      if (message.data?.kind === 'event') handleServerEvent(message.data.type, message.data.data)
      else if (message.data?.kind === 'open') syncJobs().catch(() => {})
    })
    // 拿到锁的就是组长；回调返回的 Promise 永不结束 = 一直持有，直到这个标签页关闭
    navigator.locks.request('copymanga-server-events-stream', () => {
      connect()
      return new Promise(() => {})
    }).catch(() => {})
    return
  }
  let events = null
  const sync = () => {
    if (document.hidden) {
      events?.close()
      events = null
    } else if (!events) events = connect()
  }
  document.addEventListener('visibilitychange', sync)
  sync()
}

function startBackgroundSync() {
  if (backgroundSyncStarted) return
  backgroundSyncStarted = true
  startEventStream()

  if (libraryTabIsNew) syncJobs().catch(() => {})   // tab=new 启动时没取任务快照，第一次启动后台同步时补上
  refreshDownloadedState().catch(() => {})
  loadReadingProgress().catch(() => {})
  api('/api/inventory-update').then(renderInventoryUpdate).catch(() => {})
  applyJobPolling()
}
// 任务的实时更新本来就走 SSE（/api/events），这里的轮询只是兜底：
// emit() 没写 id 字段，EventSource 重连拿不到 Last-Event-ID，断线期间的事件补不回来。
// 侧栏那个 ⟳ 按钮控制开关，状态存 localStorage，刷新页面后保持。
function jobPollEnabled() {
  return localStorage.getItem(JOB_POLL_KEY) !== '0'   // 默认开
}

function applyJobPolling() {
  if (jobPollTimer) {
    clearInterval(jobPollTimer)
    jobPollTimer = null
  }
  const enabled = jobPollEnabled()
  if (els.toggleJobPoll) {
    els.toggleJobPoll.classList.toggle('active', enabled)
    els.toggleJobPoll.setAttribute('aria-pressed', enabled ? 'true' : 'false')
    els.toggleJobPoll.title = enabled ? `任务兜底轮询：开（每 ${Math.round(jobPollIntervalMs / 1000)} 秒）` : '任务兜底轮询：关'
  }
  // 后台同步还没启动（阅读器标签页）时只更新上面的按钮状态，不起定时器：loadConfig 读到
  // 轮询间隔配置也会调到这里，不拦的话阅读器标签页照样每 5 秒轮询一次。
  // startBackgroundSync 会在启动时再调一次，那时才真正开始。
  if (!enabled || !backgroundSyncStarted) return
  // 后台标签页不轮询（开很多标签页时每个都定时请求纯属浪费连接和服务端 CPU）；切回来时 visibilitychange 里立刻对齐一次并恢复
  if (document.hidden) return
  jobPollTimer = setInterval(() => {
    syncJobs().catch(() => {})
  }, Math.max(1000, jobPollIntervalMs))
}

document.addEventListener('visibilitychange', () => {
  if (!backgroundSyncStarted) return
  applyJobPolling()
  if (!document.hidden && jobPollEnabled()) syncJobs().catch(() => {})
})

els.toggleJobPoll?.addEventListener('click', () => {
  const next = !jobPollEnabled()
  localStorage.setItem(JOB_POLL_KEY, next ? '1' : '0')
  applyJobPolling()
  if (next) syncJobs().catch(() => {})   // 刚打开立刻对齐一次，不干等一个周期
})

// 打开一条媒体路由：深链启动和 hashchange（在已开着的标签页里改 URL）共用。
async function openMediaRoute({ type, itemId, unitId, sectionId }) {
  // 先切到阅读器视图再加载：openMediaUnit 靠"打开前是哪个视图"来记 mediaReturnView，
  // 深链启动时当前视图是默认的搜索页，不先切的话"返回"会回到漫画搜索而不是媒体库。
  showView('media-viewer-view')
  // URL 里没带章节：和点"继续"一样按历史记录续读，续读位置完全一致
  if (!unitId) return resumeLibraryItem(type, itemId)
  // 带了章节：先选中条目（填好目录/阅读进度），再开章节，这样 EPUB 能从上次滚动位置接着读。
  // 这个顺序和"历史页打开"是同一套（见 resumeLibraryItem）。
  await selectLibraryItem(type, itemId)
  // 链接只带了 unit 没带章节（目录里 Ctrl+点击开新标签页就是这样）：和当前页点目录一样，
  // 从这个 unit 上次读到的章节接着读
  if (!sectionId && type !== 'gal') {
    const savedSection = savedUnitSection(unitId)
    return openMediaUnit(unitId, savedSection, { savedSection: Boolean(savedSection) })
  }
  return openMediaUnit(unitId, sectionId)
}

// 在一个已经开着的标签页里改 URL（比如粘贴了别人发的链接）不会重新加载页面，只触发
// hashchange。自己 replaceState 写 URL 不会触发它，所以不会自己打开自己；这里再比对一次
// 当前路由，相同就不重复打开。
window.addEventListener('hashchange', () => {
  const route = parseMediaRoute()
  if (!route) return
  const cur = currentMediaRoute
  if (cur && cur.type === route.type && cur.itemId === route.itemId
    && cur.unitId === route.unitId && cur.sectionId === route.sectionId) return
  openMediaRoute(route).catch((error) => alert(error.message))
})

// —— 启动 ——
// tab=new 的搜索页：配置随启动接口一起来（loadLibraryBoot），不单独取
if (!libraryTabIsNew) loadConfig().catch(() => {})
if (bootMediaRoute) {
  // 阅读器标签页：直接落在阅读器上，不启动后台同步。侧栏的任务列表靠模块顶层那次
  // api('/api/jobs') 拿到一次快照（所有标签页启动时都会跑），之后它不会实时更新，直到
  // 这个标签页离开阅读器去别的页面（showView 会启动后台同步）。
  openMediaRoute(bootMediaRoute).catch((error) => alert(error.message))
} else if (bootLibraryRoute) {
  // 媒体库搜索标签页：落在媒体库页，条件来自 URL（restoreLibraryState 里应用）。走和点「媒体库」标签同一条加载流程。
  // 点标签开出来的（tab=new）是只读页：不开 SSE、不轮询、不取 downloaded / reading-progress / inventory-update / jobs；
  // 用户在这个页里切到别的视图时（showView）才启动后台同步。从 URL 手输的 #/library（没有 tab=new）照旧。
  if (!libraryTabIsNew) startBackgroundSync()
  document.querySelector('.tab[data-view="library-view"]')?.click()
} else {
  startBackgroundSync()
}

// 配置页「读取语音列表」：经服务端转发 GSV 的 /api/voices（浏览器直连 GSV 会被跨域拦），填进 voice 输入框的候选里
els.configEpubTtsVoiceLoad?.addEventListener('click', async () => {
  els.configEpubTtsVoiceResult.textContent = '读取中...'
  try {
    const data = await api('/api/epub-tts/voices')
    const names = Object.keys(data.voices || {})
    els.configEpubTtsVoiceList.replaceChildren(...names.map((name) => Object.assign(document.createElement('option'), { value: name, label: data.voices[name]?.loaded ? `${name}（已加载）` : name })))
    els.configEpubTtsVoiceResult.textContent = names.length ? `${names.length} 个语音：${names.join('、')}` : `GSV 里没有配置语音（${data.voices_file || 'voices.json'}）`
  } catch (error) {
    els.configEpubTtsVoiceResult.textContent = `读取失败：${error.message}`
  }
})
