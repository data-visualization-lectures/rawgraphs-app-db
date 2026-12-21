import { useEffect, useRef } from 'react'
import { isTrialPreview } from '../utils/trialGate'

// 読み込みに使ったパラメータだけを URL から消す。ほかのパラメータ（lang、登録後の復帰に使う
// dvz_resume・dvz_sample、開発用の dvz_preview など）とハッシュは残す。
//
// `auth_debug` は必ず残す。共通の認証クライアントがこれを読んで、ローカルやプレビュービルドでの
// 未ログイン時のリダイレクトを止めており、データやプロジェクトの読み込み直後に消すと、
// そのままログイン画面へ飛ばされてしまう。値のない `?auth_debug` の形も崩さないよう、
// URLSearchParams で作り直さずに、クエリ文字列を & で区切って該当の組だけを取り除く。
const PROTECTED_QUERY_PARAMS = ['auth_debug']

function queryParamName(pair) {
  const rawName = pair.split('=')[0]
  try {
    return decodeURIComponent(rawName.replace(/\+/g, ' '))
  } catch (_error) {
    return rawName
  }
}

export function removeQueryParams(names) {
  const targets = names.filter((name) => !PROTECTED_QUERY_PARAMS.includes(name))
  const { pathname, search, hash } = window.location
  if (!search || search === '?') return
  const pairs = search.slice(1).split('&')
  const kept = pairs.filter((pair) => !targets.includes(queryParamName(pair)))
  if (kept.length === pairs.length) return
  const state =
    window.history && 'state' in window.history ? window.history.state : null
  window.history.replaceState(
    state,
    document.title,
    `${pathname}${kept.length ? `?${kept.join('&')}` : ''}${hash}`
  )
}

// プレビュー中（未ログイン）か。ゲートの isPreview と、アクセス状態の両方を見る
function isPreviewNow() {
  if (isTrialPreview()) return true
  const access = window.DatavizAccess
  return !!access && access.state === 'preview'
}

function getToolHeader() {
  return document.querySelector('dataviz-tool-header')
}

export default function useInitialUrlLoad({
  t,
  loadSampleRef,
  resolveCompatibleToolsForDataUrl,
  applyRecommendedRawgraphsChart,
  importSerializedProject,
  installHeaderProcessingToasts,
  showProcessingToast,
  showHeaderMessage,
  setCurrentProjectId,
  onSampleUrlLoaded,
}) {
  // プレビュー中に止められた projectId。依存の変化（言語の切り替えなど）で effect が再実行されても、
  // 同じ projectId で読み込み（とモーダル）を繰り返さない
  const gatedProjectIdRef = useRef(null)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)

    const dataUrl = params.get('data_url')
    if (dataUrl) {
      showProcessingToast(t('app.processingSample'))
      fetch(dataUrl)
        .then((res) => res.text())
        .then((text) => {
          const separator = dataUrl.endsWith('.tsv') ? '\t' : ','
          if (loadSampleRef.current) {
            loadSampleRef.current(text, separator)
          }
          if (onSampleUrlLoaded) onSampleUrlLoaded(dataUrl, separator)
        })
        .then(() => resolveCompatibleToolsForDataUrl(dataUrl))
        .then((compatibleTools) => {
          applyRecommendedRawgraphsChart(compatibleTools)
        })
        .catch((err) => console.error('data_url load failed:', err))
      removeQueryParams(['data_url', 'projectId'])
      return
    }

    const projectId = params.get('projectId')
    if (!projectId || projectId === gatedProjectIdRef.current) return

    let isActive = true

    const doLoad = async () => {
      try {
        await customElements.whenDefined('dataviz-tool-header')
        if (!isActive) return

        const header = getToolHeader()
        installHeaderProcessingToasts(header)
        const projectData = await header.loadProject(projectId)
        if (!isActive) return
        if (projectData === null || projectData === undefined) {
          // プレビュー中（未ログイン）はヘッダーが読み込みを止めて null を返し、登録を促すモーダルを出す。
          // エラー表示は重ねず、何もしない（?projectId= は残すので、ログインして戻れば読み込める）
          if (isPreviewNow()) {
            gatedProjectIdRef.current = projectId
            return
          }
          // 会員で null は、読み込めなかった（見つからない等）ということなので、従来どおりエラーを出す
          throw new Error('project not loaded')
        }

        importSerializedProject(projectData)
        setCurrentProjectId(projectId)
        removeQueryParams(['projectId'])
      } catch (err) {
        console.error('Project Load Error:', err)
        showHeaderMessage(t('app.projectLoadError'), 'error')
      }
    }

    doLoad()

    return () => {
      isActive = false
    }
  }, [
    applyRecommendedRawgraphsChart,
    importSerializedProject,
    installHeaderProcessingToasts,
    loadSampleRef,
    onSampleUrlLoaded,
    resolveCompatibleToolsForDataUrl,
    setCurrentProjectId,
    showHeaderMessage,
    showProcessingToast,
    t,
  ])
}
