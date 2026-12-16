/* v17 — 长辈模式、微信语音及图片加载兼容补丁。 */
(function () {
  'use strict'
  const app = document.getElementById('app')
  if (!app) return

  // 在移除长辈模式样式后读取原字号，再逐个元素放大，避免父子字号叠乘。
  let tracked = []
  let originals = new WeakMap()
  function scaleNewElements() {
    if (!app.classList.contains('elder-mode')) return
    const fresh = Array.from(app.querySelectorAll('*')).filter((el) =>
      !el.closest('.elder-mode-toggle') && !originals.has(el)
    )
    if (!fresh.length) return

    const liveTracked = tracked.filter((el) => el.isConnected)
    app.classList.remove('elder-mode')
    liveTracked.forEach((el) => {
      const old = originals.get(el)
      if (old) el.style.fontSize = old.inline
    })
    const sizes = fresh.map((el) => ({
      el,
      size: window.getComputedStyle(el).fontSize,
      inline: el.style.fontSize,
    }))
    app.classList.add('elder-mode')
    liveTracked.forEach((el) => {
      const old = originals.get(el)
      if (old) {
        const n = parseFloat(old.computed)
        el.style.fontSize = Number.isFinite(n) && n > 0 ? (n * 2) + 'px' : old.inline
      }
    })
    sizes.forEach((item) => {
      const n = parseFloat(item.size)
      originals.set(item.el, { inline: item.inline, computed: item.size })
      tracked.push(item.el)
      if (Number.isFinite(n) && n > 0) item.el.style.fontSize = (n * 2) + 'px'
    })
  }
  function restoreElements() {
    tracked.forEach((el) => {
      const old = originals.get(el)
      if (old && el.isConnected) el.style.fontSize = old.inline
    })
    tracked = []
    originals = new WeakMap()
  }

  // 原有按钮处理器负责切换 class；在同一次点击完成后应用/恢复字号。
  document.addEventListener('click', (event) => {
    const toggle = event.target && event.target.closest ? event.target.closest('.elder-mode-toggle') : null
    if (!toggle) return
    const wasEnabled = app.classList.contains('elder-mode')
    Promise.resolve().then(() => {
      const enabled = app.classList.contains('elder-mode')
      if (enabled && !wasEnabled) scaleNewElements()
      else if (!enabled && wasEnabled) restoreElements()
    })
  }, true)

  // 页面切换/重新渲染后，新节点也保持字号放大；不重复放大已有节点。
  const observer = new MutationObserver(() => {
    if (app.classList.contains('elder-mode')) scaleNewElements()
  })
  observer.observe(app, { childList: true, subtree: true })
  if (app.classList.contains('elder-mode')) scaleNewElements()

  // 朗读：捕获按钮点击，确保 resume + speak 发生在用户手势内，适配部分 WebKit/微信内核。
  let speakingId = null
  let speakingButton = null
  let toastTimer = null
  function showToast(message) {
    const el = document.getElementById('toast')
    if (!el) return
    el.textContent = message
    el.classList.remove('hidden')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2600)
  }
  function stopSpeech(engine) {
    try { if (engine) engine.cancel() } catch (e) { /* 忽略内核差异 */ }
    if (speakingButton) {
      speakingButton.classList.remove('speaking')
      speakingButton.setAttribute('aria-label', '朗读菜品')
    }
    speakingId = null
    speakingButton = null
  }
  document.addEventListener('click', (event) => {
    const button = event.target && event.target.closest ? event.target.closest('.dish-speak') : null
    if (!button) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const engine = window.speechSynthesis || window.webkitSpeechSynthesis
    const Utterance = window.SpeechSynthesisUtterance || window.webkitSpeechSynthesisUtterance
    if (!engine || !Utterance) {
      showToast('微信当前版本不支持语音朗读，请用 Safari/系统浏览器打开')
      return
    }
    const id = button.getAttribute('data-dish-id') || ''
    if (speakingId === id) {
      stopSpeech(engine)
      return
    }
    stopSpeech(engine)
    const text = [button.dataset.category, button.dataset.name, button.dataset.description]
      .filter(Boolean).join('。')
    if (!text) return
    const utterance = new Utterance(text)
    utterance.lang = 'zh-CN'
    utterance.rate = 0.88
    utterance.pitch = 1
    utterance.volume = 1
    try {
      const voices = typeof engine.getVoices === 'function' ? engine.getVoices() : []
      const zhVoice = voices.find((voice) => /^zh([-_]|$)/i.test(voice.lang || ''))
      if (zhVoice) utterance.voice = zhVoice
    } catch (e) { /* 部分 WebView 不提供语音列表 */ }
    speakingId = id
    speakingButton = button
    button.classList.add('speaking')
    button.setAttribute('aria-label', '停止朗读')
    utterance.onend = () => { if (speakingId === id) stopSpeech(engine) }
    utterance.onerror = () => {
      if (speakingId === id) {
        stopSpeech(engine)
        showToast('朗读启动失败，请在系统浏览器打开后重试')
      }
    }
    try {
      if (typeof engine.resume === 'function') engine.resume()
      engine.speak(utterance)
    } catch (e) {
      stopSpeech(engine)
      showToast('朗读启动失败，请在系统浏览器打开后重试')
    }
  }, true)

  // 图片签名 URL 过期/偶发失败时自动重签一次，仍失败则显示首字占位。
  document.addEventListener('error', async (event) => {
    const img = event.target
    if (!img || img.tagName !== 'IMG' || !img.getAttribute('data-path')) return
    const path = img.getAttribute('data-path')
    if (img.dataset.retried === '1') {
      const isDish = img.classList.contains('dish-img')
      const placeholder = document.createElement('div')
      placeholder.className = isDish ? 'dish-img-placeholder' : 'dishmgr-initial'
      const dishCard = img.closest('.dish-card')
      const dishRow = img.closest('.dishmgr-row')
      const nameEl = (dishCard && dishCard.querySelector('.dish-name')) ||
        (dishRow && dishRow.querySelector('.dishmgr-name'))
      placeholder.textContent = (nameEl && nameEl.textContent.trim().slice(0, 1)) || '团'
      img.replaceWith(placeholder)
      return
    }
    img.dataset.retried = '1'
    try {
      const storage = window.NYStorage
      const result = storage && await storage.resignOne(path)
      if (result && result.data) img.src = result.data
      else img.dispatchEvent(new Event('error'))
    } catch (e) {
      img.dispatchEvent(new Event('error'))
    }
  }, true)
})()
