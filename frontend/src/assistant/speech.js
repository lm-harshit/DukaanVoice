export function createRecognition(browser, language, handlers) {
  const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition
  if (!Recognition) {
    handlers.error('unsupported')
    return null
  }
  const session = new Recognition()
  session.lang = language
  session.continuous = false
  session.interimResults = true
  session.onresult = event => {
    const rows = Array.from(event.results)
    const join = items => items.map(result => result[0].transcript).join(' ').trim()
    handlers.result(join(rows.filter(result => result.isFinal)), join(rows.filter(result => !result.isFinal)))
  }
  session.onerror = event => handlers.error(event.error || 'recognition')
  session.onend = handlers.end
  return session
}

export function speak(browser, text, language) {
  if (!browser.speechSynthesis || !browser.SpeechSynthesisUtterance || !text) return false
  const utterance = new browser.SpeechSynthesisUtterance(text)
  utterance.lang = language
  const voices = browser.speechSynthesis.getVoices?.() ?? []
  if (voices.length) {
    const voice = voices.find(entry => entry.lang === language) ??
      voices.find(entry => entry.lang.startsWith(language.slice(0, 2)))
    if (!voice) return false
    utterance.voice = voice
  }
  browser.speechSynthesis.cancel()
  browser.speechSynthesis.speak(utterance)
  return true
}
