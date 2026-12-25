// Entrada ao rolar, abas e capítulos das quatro direções. As cenas são do scene-player.js.
document.documentElement.classList.add('js')
// No iPhone o instalador do Android não serve: o botão principal abre o app no navegador.
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  document.querySelectorAll('[data-cta=primary]').forEach((a) => { a.href = 'app/'; a.removeAttribute('download'); a.textContent = 'Usar no iPhone' })
  document.querySelectorAll('.hero [data-web], .top [data-web]').forEach((a) => a.remove())
}
const reveal = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target) } }), { threshold: 0.12 })
// Dentro da página de escolha (quadro), tudo já aparece; o movimento se vê em tela cheia.
const isFramed = window !== window.top
if (isFramed) document.documentElement.classList.add('framed')
if (isFramed) document.documentElement.style.overflow = 'hidden'
document.querySelectorAll('[data-reveal]').forEach((e) => (isFramed ? e.classList.add('in') : reveal.observe(e)))

document.querySelectorAll('[role=tablist]').forEach((list) => {
  const tabs = [...list.querySelectorAll('[role=tab]')]
  const select = (tab, focus) => {
    tabs.forEach((t) => {
      const on = t === tab
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on
    })
    if (focus) tab.focus()
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab))
    tab.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
      if (step) { e.preventDefault(); select(tabs[(i + step + tabs.length) % tabs.length], true) }
    })
  })
})

// O item da lista acende quando a cena da mesma seção chega nele.
document.querySelectorAll('[data-lit]').forEach((section) => {
  const scene = section.querySelector('[data-scene]'), parts = section.querySelectorAll('[data-part]')
  new MutationObserver(() => parts.forEach((p) => p.classList.toggle('now', p.dataset.part === scene.dataset.state))).observe(scene, { attributes: true, attributeFilter: ['data-state'] })
})

const stage = document.querySelector('[data-day-stage]')
if (stage) {
  const chapters = [...document.querySelectorAll('[data-hour]')]
  // Recursos com cena: no computador as cenas moram no celular preso; na tela estreita, cada uma no seu texto.
  const homes = chapters.map((c) => c.querySelector('.in .phone')), live = homes.map((h) => h?.querySelector('[data-scene]')).filter(Boolean)
  const layers = live.length ? live : [...stage.querySelectorAll('.lay')]
  const pin = stage.closest('.pin'), column = pin.parentElement
  const clock = stage.querySelector('.bar span')
  let current = 0
  const show = (next) => {
    if (next === current) return
    chapters.forEach((c, i) => c.classList.toggle('on', i === next))
    // A tela nova entra por cima da antiga, que continua inteira embaixo: nunca aparecem duas misturadas.
    layers.forEach((l, i) => { l.classList.toggle('was', i === current); l.classList.toggle('on', i === next) })
    current = next
    if (clock) clock.textContent = chapters[next].dataset.hour.replace('h', ':00')
    live[next]?.__scenePlayer?.restart?.()
  }
  // No quadro da página de escolha quem rola é a página de fora: a posição vem dela, e o celular é levado junto.
  const host = isFramed ? window.top : window
  const follow = () => {
    let top = 0, height = innerHeight
    if (isFramed) {
      const frame = window.frameElement.getBoundingClientRect(), scale = frame.width / innerWidth
      top = -frame.top / scale
      height = host.innerHeight / scale
      const room = column.getBoundingClientRect(), space = room.height - pin.offsetHeight
      pin.style.transform = `translateY(${Math.min(space, Math.max(0, top + 76 / scale - room.top))}px)`
    }
    const middle = top + height / 2
    const distance = (c) => { const r = c.getBoundingClientRect(); return Math.abs(r.top + r.height / 2 - middle) + Math.abs(r.left + r.width / 2 - innerWidth / 2) }
    show(chapters.reduce((best, c, i) => (distance(c) < distance(chapters[best]) ? i : best), 0))
  }
  if (live.length) {
    live[0].classList.add('on')
    const narrow = matchMedia('(max-width: 860px)')
    const place = () => live.forEach((scene, i) => (narrow.matches ? homes[i] : stage).append(scene))
    narrow.addEventListener('change', place)
    place()
  }
  // A frase do texto acende quando a cena mostra aquilo.
  live.forEach((scene, i) => {
    const parts = [...chapters[i].querySelectorAll('[data-part]')]
    new MutationObserver(() => parts.forEach((p) => p.classList.toggle('now', p.dataset.part === scene.dataset.state))).observe(scene, { attributes: true, attributeFilter: ['data-state'] })
  })
  let queued = false
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; follow() }) } }
  host.addEventListener('scroll', queue, { passive: true })
  document.querySelector('.chs')?.addEventListener('scroll', queue, { passive: true })
  host.addEventListener('resize', queue)
  addEventListener('pagehide', () => { host.removeEventListener('scroll', queue); host.removeEventListener('resize', queue) })
  follow()
}
