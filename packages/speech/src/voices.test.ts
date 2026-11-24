import { describe, expect, it } from 'vitest'
import { loadVoices, pickVoice, voicesFor } from './voices.ts'

const voice = (
  voiceURI: string,
  lang: string,
  extra: { default?: boolean; local?: boolean } = {},
) => ({
  voiceURI,
  lang,
  default: extra.default ?? false,
  localService: extra.local ?? false,
})

const voices = [
  voice('de', 'de-DE', { default: true }),
  voice('en-remote', 'en-US'),
  voice('en-local', 'en-GB', { local: true }),
  voice('fr', 'fr-FR', { local: true }),
]

describe('pickVoice', () => {
  it('takes the preferred voice when it is installed', () =>
    expect(pickVoice(voices, { lang: 'en', preferred: 'fr' })?.voiceURI).toBe('fr'))

  it('else a local voice for the language', () =>
    expect(pickVoice(voices, { lang: 'en-AU', preferred: 'gone' })?.voiceURI).toBe('en-local'))

  it("else the language's default", () =>
    expect(
      pickVoice([...voices, voice('en-default', 'en-US', { default: true })], { lang: 'en' })
        ?.voiceURI,
    ).toBe('en-default'))

  it('else the overall default, else nothing', () => {
    expect(pickVoice(voices, { lang: 'ja' })?.voiceURI).toBe('de')
    expect(pickVoice([], { lang: 'en' })).toBeNull()
  })
})

it('voicesFor matches on the base language', () =>
  expect(voicesFor(voices, 'EN').map((v) => v.voiceURI)).toEqual(['en-remote', 'en-local']))

it('loadVoices is empty where there is no speech synthesis', async () =>
  expect(await loadVoices()).toEqual([]))

it('loadVoices takes no arguments, so it works as a query function', () =>
  expect(loadVoices.length).toBe(0))
