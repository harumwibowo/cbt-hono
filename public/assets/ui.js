/* LEMBAR — tombol mata untuk semua field password. */
(function () {
  'use strict'

  var EYE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 12s3.6-6.5 9.5-6.5S21.5 12 21.5 12s-3.6 6.5-9.5 6.5S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.9"/></svg>'
  var EYE_OFF =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 6.2A9.9 9.9 0 0 1 12 6.1c5.9 0 9.5 5.9 9.5 5.9a17 17 0 0 1-2.3 3"/><path d="M6.2 7.7A17 17 0 0 0 2.5 12s3.6 5.9 9.5 5.9c1.4 0 2.6-.3 3.7-.8"/><path d="M9.9 10.1a3 3 0 0 0 4.2 4.2"/></svg>'

  function enhance(input) {
    if (input.dataset.pwReady === '1') return
    input.dataset.pwReady = '1'

    var wrap = document.createElement('span')
    wrap.className = 'pw-wrap'
    input.parentNode.insertBefore(wrap, input)
    wrap.appendChild(input)

    var button = document.createElement('button')
    button.type = 'button'
    button.className = 'pw-toggle'
    button.innerHTML = EYE
    button.setAttribute('aria-label', 'Tampilkan password')
    button.setAttribute('aria-pressed', 'false')
    button.title = 'Tampilkan password'

    button.addEventListener('click', function () {
      var showing = input.type === 'text'
      input.type = showing ? 'password' : 'text'
      button.innerHTML = showing ? EYE : EYE_OFF
      button.setAttribute('aria-pressed', showing ? 'false' : 'true')
      button.setAttribute('aria-label', showing ? 'Tampilkan password' : 'Sembunyikan password')
      button.title = showing ? 'Tampilkan password' : 'Sembunyikan password'
      input.focus()
    })

    wrap.appendChild(button)
  }

  var fields = document.querySelectorAll('input[type="password"]')
  Array.prototype.forEach.call(fields, enhance)
})()
