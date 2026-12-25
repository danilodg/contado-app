/*
 * Cenas do produto em uso (skill landing-page, scenes.md): a tela real do produto, copiada em HTML com dados de
 * demonstração, conta um uso sozinha. Uma seta branca desliza até cada botão, clica (onda roxa), digita, arrasta e a
 * tela muda. Sem vídeo: leve, nítido em qualquer tamanho e legível sem JavaScript.
 *
 * Copie este arquivo para a página e carregue com <script src="scene-player.js" defer></script>. Cada cena:
 *
 *   <figure>
 *     <div data-scene data-proof="screen-board" aria-label="Quadro de tarefas"> ...a tela copiada...
 *       <script type="application/json" data-scene-script>
 *         [{ "click": "#new" }, { "type": "#title", "text": "Revisar contrato" }, { "set": "#card", "addClass": "is-done" }]
 *       </script>
 *     </div>
 *     <figcaption>Tela real do <produto>, com dados de demonstração</figcaption>
 *   </figure>
 *
 * Ações (uma por passo; o seletor procura dentro da cena):
 *   point "<sel>"                     a seta desliza em curva até o elemento
 *   click "<sel>"                     desliza, aperta e solta a onda roxa; "press": true afunda o botão
 *   type "<sel>", text "..."          escreve letra a letra (campo ou texto); "speed" em ms por letra
 *   set "<sel>", addClass/removeClass/toggleClass "a b", attr {...}, text "..."   muda a tela
 *   state "nome"                      põe data-state="nome" na cena (o CSS da página mostra cada estado)
 *   show "<sel>" / hide "<sel>"       entra e sai (opacidade e 8 px); "from": "top" | "right" | "none" e "ms" mudam a entrada
 *   insert "<sel>"                    item novo numa lista: os de baixo descem e abrem o lugar, ele aparece ("delay" em ms)
 *   glow "<sel>"                      contorno claro que acende e apaga em volta do elemento ("ms"; "light": true em fundo escuro)
 *   fly "<sel>", from "<sel>", to "<sel>"   leva um selo de um elemento a outro, em curva, e some ("ms")
 *   drag "<sel>", to "<sel>"          a seta leva o elemento até o destino, onde ele fica
 *   scroll "<sel>", to 320 | "<sel>"  rola uma lista dentro da cena
 *   count "<sel>", to 12              número subindo (só dentro da cena; número de prova aparece pronto);
 *                                     "from" 3029.28 e "money": true contam dinheiro, com centavos ("ms")
 *   wait 800                          espera, em ms
 *   together [passos]                 passos ao mesmo tempo
 *
 * Comportamento:
 *   - toca só com 35% da cena na tela; pausa fora dela e com a aba escondida; repete depois de data-loop-pause ms
 *     (padrão 2600). A volta é uma fusão: a primeira tela aparece por cima da última e a moldura nunca some (rewind);
 *   - "reduzir movimento": sem seta e sem espera, a cena vai direto ao estado final e para (data-scene-final);
 *   - "sua vez": com mouse de verdade em cima da cena, o roteiro pausa e a seta some (data-your-turn); ao sair, volta;
 *   - data-tilt="6" (graus) num quadro: inclina seguindo o mouse, só com ponteiro fino; volta ao sair;
 *   - data-flatten="12" (graus) num quadro: começa deitado e se endireita conforme a página rola;
 *   - data-chapter="nome" data-stage="#palco" num texto: ao rolar até ele, o palco recebe data-chapter="nome".
 * Celular: a cena é o celular desenhado (moldura incluída); a seta anda por cima dele e pode passar da borda.
 * O passo atual fica em data-scene-step, para conferir. Testar: node --test claude/skills/landing-page/template/scene-player.test.cjs
 */
(function (root, factory) {
  const api = factory()
  if (typeof module === 'object' && module.exports) module.exports = api
  else {
    root.ScenePlayer = api
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => api.start())
    else api.start()
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const ACTIONS = ['point', 'click', 'type', 'set', 'state', 'show', 'hide', 'insert', 'glow', 'fly', 'drag', 'scroll', 'count', 'wait', 'together']
  const WITH_TARGET = ['point', 'click', 'type', 'set', 'show', 'hide', 'insert', 'glow', 'fly', 'drag', 'scroll', 'count']

  const actionOf = step => ACTIONS.find(name => step && typeof step === 'object' && Object.prototype.hasOwnProperty.call(step, name))

  /** Erros do roteiro, em português, para o console e para o teste. */
  function validateScript(steps, where = 'roteiro') {
    if (!Array.isArray(steps)) return [`${where}: o roteiro é uma lista de passos`]
    const errors = []
    steps.forEach((step, i) => {
      const at = `${where}, passo ${i + 1}`
      const name = actionOf(step)
      if (!name) return errors.push(`${at}: ação desconhecida (${JSON.stringify(step).slice(0, 60)}); use uma destas: ${ACTIONS.join(', ')}`)
      if (WITH_TARGET.includes(name) && (typeof step[name] !== 'string' || !step[name].trim())) errors.push(`${at}: "${name}" precisa do seletor do elemento`)
      if (name === 'type' && typeof step.text !== 'string') errors.push(`${at}: "type" precisa de "text"`)
      if (name === 'drag' && typeof step.to !== 'string') errors.push(`${at}: "drag" precisa de "to" (seletor do destino)`)
      if (name === 'fly' && (typeof step.from !== 'string' || typeof step.to !== 'string')) errors.push(`${at}: "fly" precisa de "from" e "to" (seletores)`)
      if (name === 'count' && typeof step.to !== 'number') errors.push(`${at}: "count" precisa de "to" (número)`)
      if (name === 'wait' && !(step.wait >= 0)) errors.push(`${at}: "wait" é um número de ms`)
      if (name === 'together') errors.push(...validateScript(step.together, `${at} (together)`))
    })
    return errors
  }

  /** Sinal de que a volta em curso foi abandonada para recomeçar (player.restart). */
  const RESTART = Symbol('restart')

  /**
   * Relógio que pausa: guarda os motivos (fora da tela, aba escondida, a pessoa com o mouse em cima) e só anda
   * sem nenhum. As animações registradas param e voltam junto.
   */
  function createControl(timers = { set: (fn, ms) => setTimeout(fn, ms) }) {
    const reasons = new Set()
    const animations = new Set()
    let waiters = []
    // Recomeçar: a volta em curso para no próximo passo, mesmo pausada, e quem chamou começa outra.
    let stopped = false
    const check = () => { if (stopped) throw RESTART }
    const wake = () => { const ready = waiters; waiters = []; ready.forEach(fn => fn()) }
    const control = {
      restart() { stopped = true; animations.forEach(a => a.cancel()); wake() },
      ready() { stopped = false },
      get paused() { return reasons.size > 0 },
      pause(reason) { reasons.add(reason); animations.forEach(a => a.pause()) },
      resume(reason) {
        reasons.delete(reason)
        if (reasons.size) return
        animations.forEach(a => a.play())
        wake()
      },
      async whenPlaying() { check(); if (reasons.size) await new Promise(fn => waiters.push(fn)); check() },
      /** Espera ms de tempo tocando: pausa não conta. */
      async sleep(ms) {
        let left = ms
        while (left > 0) {
          await control.whenPlaying()
          const slice = Math.min(left, 40)
          await new Promise(fn => timers.set(fn, slice))
          check()
          if (!reasons.size) left -= slice
        }
      },
      /** Animação da Web Animations que obedece à pausa. */
      async track(animation) {
        animations.add(animation)
        if (reasons.size) animation.pause()
        try { await animation.finished } catch { /* cancelada ao repetir */ } finally { animations.delete(animation) }
        check()
      },
    }
    return control
  }

  /** Roda os passos em ordem; `ops` faz cada ação (na página ou, no teste, de mentira). */
  async function runSteps(steps, ops, control, onStep = () => {}) {
    for (let i = 0; i < steps.length; i++) {
      await control.whenPlaying()
      onStep(i)
      await runStep(steps[i], ops, control)
    }
  }

  async function runStep(step, ops, control) {
    const name = actionOf(step)
    if (name === 'together') return void await Promise.all(step.together.map(s => runStep(s, ops, control)))
    if (name === 'wait') return ops.instant ? undefined : control.sleep(step.wait)
    return ops[name](step)
  }

  // ---------- na página ----------

  const CSS = `
[data-scene]{position:relative}
.scene-cursor{position:absolute;left:0;top:0;width:28px;height:28px;margin:-3px 0 0 -4px;z-index:30;pointer-events:none;opacity:0;filter:drop-shadow(0 3px 6px rgba(15,12,40,.35));transition:opacity .3s}
.scene-cursor.is-on{opacity:1}
[data-your-turn] .scene-cursor{opacity:0}
.scene-cursor svg{display:block;transform-origin:4px 3px;transition:transform .12s cubic-bezier(.3,0,.2,1)}
.scene-cursor.is-pressed svg{transform:scale(.82)}
.scene-ripple{position:absolute;width:74px;height:74px;margin:-37px 0 0 -37px;border-radius:50%;pointer-events:none;z-index:29;border:2px solid rgba(114,84,233,.85);background:radial-gradient(circle,rgba(114,84,233,.22),rgba(114,84,233,0) 70%)}
.scene-glow{position:absolute;z-index:28;pointer-events:none;border-radius:12px;border:2px solid #1f9d7c;background:rgba(31,157,124,.12);box-shadow:0 0 0 5px rgba(31,157,124,.14)}
.scene-glow.is-light{border-color:#a6e6d0;background:rgba(166,230,208,.16);box-shadow:0 0 0 4px rgba(166,230,208,.14)}
[data-tilt],[data-flatten]{transform:perspective(1400px) rotateX(calc(var(--flatten-x,0deg) + var(--tilt-x,0deg))) rotateY(var(--tilt-y,0deg));transition:transform .5s cubic-bezier(.2,.8,.2,1)}
[data-tilt].is-tilting{transition:transform .12s linear}`
  const ARROW = '<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M4 3 L4 22 L9.2 17.4 L12.6 25 L16 23.5 L12.7 16.1 L19.6 15.6 Z" fill="#fff" stroke="#1d2433" stroke-width="1.6" stroke-linejoin="round"/></svg>'

  const SOFT = 'cubic-bezier(.22,1,.36,1)'

  const media = query => typeof matchMedia === 'function' && matchMedia(query).matches
  const isReduced = () => media('(prefers-reduced-motion: reduce)')
  const isFinePointer = () => media('(hover: hover) and (pointer: fine)')

  function installStyle() {
    if (document.getElementById('scene-player-style')) return
    const style = document.createElement('style')
    style.id = 'scene-player-style'
    style.textContent = CSS
    document.head.appendChild(style)
  }

  /** Ações de verdade dentro de uma cena. Coordenadas em px da cena, sem a inclinação. */
  function sceneOps(scene, control, { instant }) {
    const find = selector => {
      const el = scene.querySelector(selector)
      if (!el) throw new Error(`cena "${scene.id || scene.getAttribute('aria-label') || '?'}": não achei ${selector}`)
      return el
    }
    const cursor = scene.querySelector(':scope > .scene-cursor')
    let at = null
    const pointOf = el => {
      const s = scene.getBoundingClientRect(), r = el.getBoundingClientRect()
      const kx = scene.offsetWidth / (s.width || 1), ky = scene.offsetHeight / (s.height || 1)
      return { x: (r.left - s.left + Math.min(r.width / 2, 60)) * kx, y: (r.top - s.top + r.height / 2) * ky }
    }
    const translate = (p, origin = { x: 0, y: 0 }) => `translate(${p.x - origin.x}px,${p.y - origin.y}px)`
    const glide = async (to, carry) => {
      const from = at || { x: scene.offsetWidth * 0.8, y: scene.offsetHeight * 0.78 }
      cursor.classList.add('is-on')
      const dx = to.x - from.x, dy = to.y - from.y
      const duration = Math.max(500, Math.min(1100, 380 + Math.hypot(dx, dy) * 0.55))
      const path = [from, { x: from.x + dx / 2 - dy * 0.12, y: from.y + dy / 2 + dx * 0.12 }, to]
      const options = { duration, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' }
      const moves = [control.track(cursor.animate(path.map((p, i) => ({ transform: translate(p), offset: i / 2 })), options))]
      if (carry) moves.push(control.track(carry.el.animate(path.map((p, i) => ({ transform: translate(p, carry.from), offset: i / 2 })), options)))
      await Promise.all(moves)
      cursor.style.transform = translate(to)
      cursor.getAnimations().forEach(a => a.cancel())
      at = to
    }
    const press = async () => {
      cursor.classList.add('is-pressed')
      const ripple = document.createElement('div')
      ripple.className = 'scene-ripple'
      ripple.style.left = `${at.x}px`
      ripple.style.top = `${at.y}px`
      scene.appendChild(ripple)
      control.track(ripple.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' })).catch(() => {}).then(() => ripple.remove())
      await control.sleep(170)
      cursor.classList.remove('is-pressed')
      await control.sleep(110)
    }
    const classes = value => String(value || '').split(/\s+/).filter(Boolean)
    const setText = (el, text) => { if (/^(INPUT|TEXTAREA)$/.test(el.tagName)) el.value = text; else el.textContent = text }
    const ENTER = { top: 'translateY(-110%)', right: 'translateX(28px)', none: 'none' }
    const reveal = async (el, show, step) => {
      if (show) el.hidden = false
      if (!instant) {
        const frames = [{ opacity: 0, transform: ENTER[step.from] || 'translateY(8px)' }, { opacity: 1, transform: 'none' }]
        await control.track(el.animate(show ? frames : frames.reverse(), { duration: step.ms || 280, easing: step.ms ? SOFT : 'ease-out' }))
      }
      if (!show) el.hidden = true
    }
    /** Lugar do elemento em px da cena. */
    const boxOf = el => {
      const s = scene.getBoundingClientRect(), r = el.getBoundingClientRect()
      const kx = scene.offsetWidth / (s.width || 1), ky = scene.offsetHeight / (s.height || 1)
      return { x: (r.left - s.left) * kx, y: (r.top - s.top) * ky, w: r.width * kx, h: r.height * ky }
    }
    return {
      instant,
      async point(step) { if (!instant) await glide(pointOf(find(step.point))) },
      async click(step) { const el = find(step.click); if (!instant) { await glide(pointOf(el)); await Promise.all([press(), step.press && control.track(el.animate([{ transform: 'none' }, { transform: 'scale(.94)', offset: .4 }, { transform: 'none' }], { duration: 360, easing: 'ease-in-out' }))]) } },
      async type(step) {
        const el = find(step.type)
        if (instant) return setText(el, step.text)
        await glide(pointOf(el))
        await press()
        for (let n = 1; n <= step.text.length; n++) { setText(el, step.text.slice(0, n)); await control.sleep(step.speed || 55) }
      },
      async set(step) {
        const el = find(step.set)
        classes(step.addClass).forEach(c => el.classList.add(c))
        classes(step.removeClass).forEach(c => el.classList.remove(c))
        classes(step.toggleClass).forEach(c => el.classList.toggle(c))
        for (const [name, value] of Object.entries(step.attr || {})) {
          if (value === null || value === false) el.removeAttribute(name)
          else el.setAttribute(name, value === true ? '' : String(value))
        }
        if (typeof step.text === 'string') setText(el, step.text)
      },
      async state(step) { scene.setAttribute('data-state', step.state) },
      show: step => reveal(find(step.show), true, step),
      hide: step => reveal(find(step.hide), false, step),
      async insert(step) {
        if (instant) return
        const el = find(step.insert), next = []
        for (let e = el.nextElementSibling; e; e = e.nextElementSibling) next.push(e)
        const up = next.length ? `translateY(${el.offsetTop - next[0].offsetTop}px)` : 'none'
        const options = { duration: step.ms || 520, delay: step.delay || 0, easing: SOFT, fill: 'backwards' }
        await Promise.all([
          ...next.map(e => control.track(e.animate([{ transform: up }, { transform: 'none' }], options))),
          control.track(el.animate([{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 0, transform: 'translateY(-14px)', offset: .35 }, { opacity: 1, transform: 'none' }], options)),
        ])
      },
      async glow(step) {
        if (instant) return
        const b = boxOf(find(step.glow)), ring = document.createElement('div')
        ring.className = step.light ? 'scene-glow is-light' : 'scene-glow'
        ring.setAttribute('aria-hidden', 'true')
        Object.assign(ring.style, { left: `${b.x - 4}px`, top: `${b.y - 3}px`, width: `${b.w + 8}px`, height: `${b.h + 6}px` })
        scene.appendChild(ring)
        try { await control.track(ring.animate([{ opacity: 0, transform: 'scale(1.04)' }, { opacity: 1, transform: 'none', offset: .18 }, { opacity: 1, transform: 'none', offset: .72 }, { opacity: 0, transform: 'none' }], { duration: step.ms || 1800, easing: 'ease-out' })) } finally { ring.remove() }
      },
      async fly(step) {
        if (instant) return
        const el = find(step.fly), a = boxOf(find(step.from)), b = boxOf(find(step.to))
        el.hidden = false
        const at = (box, share) => ({ x: box.x + box.w * share - el.offsetWidth / 2, y: box.y + box.h / 2 - el.offsetHeight / 2 })
        const p = at(a, .5), q = at(b, .5), bend = Math.min(90, Math.hypot(q.x - p.x, q.y - p.y) * .22)
        // Curva de Bézier em 12 pontos: aparece no lugar de saída, viaja e se desfaz no destino.
        const frames = Array.from({ length: 13 }, (_, i) => {
          const t = i / 12, m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - bend * 2 }
          const on = axis => (1 - t) ** 2 * p[axis] + 2 * t * (1 - t) * m[axis] + t * t * q[axis]
          return { transform: `translate(${on('x')}px,${on('y')}px) scale(${t < .12 ? .8 + t * 1.7 : 1})`, opacity: t < .12 ? t / .12 : t > .88 ? (1 - t) / .12 : 1 }
        })
        try { await control.track(el.animate(frames, { duration: step.ms || 1100, easing: 'cubic-bezier(.45,.05,.3,1)' })) } finally { el.hidden = true }
      },
      async drag(step) {
        const el = find(step.drag), target = find(step.to)
        if (instant) return void target.appendChild(el)
        const from = pointOf(el)
        await glide(from)
        cursor.classList.add('is-pressed')
        await control.sleep(120)
        await glide(pointOf(target), { el, from })
        el.getAnimations().forEach(a => a.cancel())
        target.appendChild(el)
        cursor.classList.remove('is-pressed')
        await control.sleep(120)
      },
      async scroll(step) {
        const box = find(step.scroll)
        const end = typeof step.to === 'number' ? step.to : box.scrollTop + find(step.to).getBoundingClientRect().top - box.getBoundingClientRect().top - 12
        if (instant) return void (box.scrollTop = end)
        const start = box.scrollTop, duration = 700
        for (let t = 20; t < duration; t += 20) { box.scrollTop = start + (end - start) * (1 - (1 - t / duration) ** 3); await control.sleep(20) }
        box.scrollTop = end
      },
      async count(step) {
        const el = find(step.count), start = parseFloat(el.textContent.replace(/[^\d.-]+/g, '')) || 0
        if (step.money) {
          const write = value => { el.textContent = value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
          if (instant) return write(step.to)
          const from = step.from ?? step.to, turns = Math.round((step.ms || 900) / 40)
          write(from)
          if (step.delay) await control.sleep(step.delay)
          for (let i = 1; i <= turns; i++) { write(from + (step.to - from) * (1 - (1 - i / turns) ** 3)); await control.sleep(40) }
          return
        }
        if (instant) return void (el.textContent = String(step.to))
        for (let i = 1; i <= 18; i++) { el.textContent = String(Math.round(start + (step.to - start) * i / 18)); await control.sleep(40) }
      },
    }
  }

  function readScript(scene) {
    const tag = scene.querySelector('script[data-scene-script]')
    if (!tag) return null
    try { return JSON.parse(tag.textContent) } catch (e) { console.warn(`[scene-player] roteiro ilegível: ${e.message}`); return null }
  }

  const frameList = root => [root, ...root.querySelectorAll('*')].filter(el => [...el.children].some(c => c.classList.contains('lay')))

  /**
   * Volta ao começo sem piscar (25/12/2026: a cena inteira apagava, com a moldura, e reaparecia de uma vez).
   * A primeira tela, nova, aparece por cima da última em todos os quadros ao mesmo tempo; só depois o que ficou embaixo
   * é trocado, sem recriar nada do que está à vista. Cena sem camadas (.lay) apaga, troca e acende.
   */
  async function rewind(scene, initial, control) {
    const fresh = scene.cloneNode(false)
    fresh.innerHTML = initial
    const lives = frameList(scene), news = frameList(fresh)
    const fade = (el, from, to, ms) => control.track(el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: 'ease-in-out', fill: 'both' }))
    scene.classList.add('is-resetting')
    scene.querySelector(':scope > .scene-cursor')?.classList.remove('is-on')
    if (!news.length || lives.length !== news.length) {
      const parts = () => [...scene.children].filter(el => el.tagName !== 'SCRIPT')
      await Promise.all(parts().map(el => fade(el, 1, 0, 260)))
      scene.innerHTML = initial
      await Promise.all(parts().map(el => fade(el, 0, 1, 320)))
      parts().forEach(el => el.getAnimations().forEach(a => a.cancel()))
      return
    }
    const pairs = lives.map((live, i) => ({ live, next: [...news[i].childNodes], first: [...news[i].children].filter(el => el.classList.contains('lay') && !el.hidden) }))
    // O que muda por atributo fora das telas (ex.: qual celular está em destaque) volta junto com a fusão.
    lives.forEach((live, i) => {
      for (let a = live, b = news[i]; a !== scene && b; a = a.parentElement, b = b.parentElement) {
        [...a.attributes].forEach(({ name }) => { if (!b.hasAttribute(name)) a.removeAttribute(name) });
        [...b.attributes].forEach(({ name, value }) => { if (a.getAttribute(name) !== value) a.setAttribute(name, value) })
      }
    })
    await Promise.all(pairs.flatMap(({ live, first }) => first.map(el => {
      live.append(el)
      return fade(el, 0, 1, 700)
    })))
    for (const { live, next, first } of pairs) {
      [...live.childNodes].forEach(node => { if (!first.includes(node) && !node.classList?.contains('scene-cursor')) node.remove() })
      // Em volta das telas que já estão à vista, sem tirá-las do lugar.
      let mark = first[0]
      next.forEach(node => { if (first.includes(node)) mark = node.nextSibling; else live.insertBefore(node, mark) })
      first.forEach(el => el.getAnimations().forEach(a => a.cancel()))
    }
  }

  /** Liga uma cena: roteiro, visibilidade, pausa, "sua vez" e "reduzir movimento". */
  function playScene(scene, steps = readScript(scene)) {
    if (!steps || scene.__scenePlayer) return scene.__scenePlayer || null
    const errors = validateScript(steps, scene.id || 'cena')
    if (errors.length) { errors.forEach(e => console.warn(`[scene-player] ${e}`)); return null }
    installStyle()
    const control = createControl()
    const initial = scene.innerHTML
    const addCursor = () => {
      const cursor = document.createElement('div')
      cursor.className = 'scene-cursor'
      cursor.setAttribute('aria-hidden', 'true')
      cursor.innerHTML = ARROW
      scene.appendChild(cursor)
    }
    const player = { control, scene }
    scene.__scenePlayer = player
    const report = e => console.warn(`[scene-player] ${e.message}`)

    // Reduzir movimento: sem seta e sem espera, direto ao fim.
    if (isReduced()) {
      addCursor()
      runSteps(steps, sceneOps(scene, control, { instant: true }), control).then(() => scene.setAttribute('data-scene-final', ''), report)
      return player
    }

    control.pause('offscreen')
    if (typeof IntersectionObserver === 'function') {
      new IntersectionObserver(entries => entries.forEach(e => (e.intersectionRatio >= 0.35 ? control.resume('offscreen') : control.pause('offscreen'))), { threshold: [0, 0.35, 0.6, 1] }).observe(scene)
    } else control.resume('offscreen')
    const onTab = () => (document.hidden ? control.pause('tab') : control.resume('tab'))
    document.addEventListener('visibilitychange', onTab)
    onTab()
    // "Sua vez": só mouse de verdade; toque e caneta passam sem pausar.
    scene.addEventListener('pointerenter', e => {
      if (e.pointerType !== 'mouse' || !isFinePointer()) return
      scene.setAttribute('data-your-turn', '')
      control.pause('user')
    })
    scene.addEventListener('pointerleave', e => {
      if (e.pointerType !== 'mouse') return
      scene.removeAttribute('data-your-turn')
      control.resume('user')
    })

    player.restart = control.restart
    ;(async () => {
      let clean = false
      for (;;) {
        if (!clean) scene.innerHTML = initial
        clean = false
        scene.removeAttribute('data-state')
        scene.classList.remove('is-resetting')
        scene.querySelectorAll(':scope > :is(.scene-cursor, .scene-ripple, .scene-glow)').forEach(el => el.remove())
        addCursor()
        control.ready()
        try {
          await runSteps(steps, sceneOps(scene, control, { instant: false }), control, i => scene.setAttribute('data-scene-step', String(i + 1)))
          scene.setAttribute('data-scene-step', 'done')
          await control.sleep(Number(scene.getAttribute('data-loop-pause')) || 2600)
          await rewind(scene, initial, control)
          clean = true
        } catch (e) { if (e !== RESTART) throw e }
      }
    })().catch(report)
    return player
  }

  function tilt(frame) {
    if (isReduced() || !isFinePointer()) return
    const max = Number(frame.getAttribute('data-tilt')) || 6
    frame.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse') return
      const r = frame.getBoundingClientRect()
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5
      frame.classList.add('is-tilting')
      frame.style.setProperty('--tilt-x', `${(-y * max).toFixed(2)}deg`)
      frame.style.setProperty('--tilt-y', `${(x * max).toFixed(2)}deg`)
    })
    frame.addEventListener('pointerleave', () => {
      frame.classList.remove('is-tilting')
      frame.style.setProperty('--tilt-x', '0deg')
      frame.style.setProperty('--tilt-y', '0deg')
    })
  }

  function flatten(frames) {
    if (!frames.length || isReduced()) return
    let queued = false
    const update = () => {
      queued = false
      for (const frame of frames) {
        const max = Number(frame.getAttribute('data-flatten')) || 12
        // Deitado com o topo da moldura no fim da tela; reto quando ela chega a um terço da altura.
        const progress = Math.min(1, Math.max(0, (innerHeight - frame.getBoundingClientRect().top) / (innerHeight * 0.66)))
        frame.style.setProperty('--flatten-x', `${(max * (1 - progress)).toFixed(2)}deg`)
      }
    }
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update) } }, { passive: true })
    update()
  }

  function chapters(items) {
    if (!items.length || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(entries => entries.forEach(e => {
      if (!e.isIntersecting) return
      const stage = document.querySelector(e.target.getAttribute('data-stage'))
      if (stage) stage.setAttribute('data-chapter', e.target.getAttribute('data-chapter'))
    }), { rootMargin: '-45% 0px -45% 0px' })
    items.forEach(item => observer.observe(item))
  }

  function start(root = document) {
    installStyle()
    root.querySelectorAll('[data-scene]').forEach(scene => playScene(scene))
    root.querySelectorAll('[data-tilt]').forEach(tilt)
    flatten([...root.querySelectorAll('[data-flatten]')])
    chapters([...root.querySelectorAll('[data-chapter][data-stage]')])
  }

  return { ACTIONS, actionOf, rewind, validateScript, createControl, runSteps, playScene, start }
})
