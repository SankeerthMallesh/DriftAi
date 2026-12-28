// The branches show real brands in their own colors, each once.
import assert from 'node:assert/strict'
import test from 'node:test'
import { branchLogos } from '../src/landing/logos.ts'

const FIRST = ['Instagram','Google','Figma','YouTube','Shopify','TikTok','Notion','Stripe','Slack','WhatsApp','GitHub','Spotify','LinkedIn','X','Discord','Gmail','ChatGPT','Pinterest','Facebook','Amazon','Etsy','Mastercard','Snapchat','Reddit','Dropbox','Google Drive','Airbnb','Canva','HubSpot','Mailchimp','Telegram','Cloudflare','PayPal','Apple','Google Maps','Airtable','Netflix','Asana','Square','Twitch','Messenger','DoorDash','Trello','Microsoft']
const COLORS = {
  Slack: ['#E01E5A', '#36C5F0', '#2EB67D', '#ECB22E'], Mastercard: ['#eb001b', '#f79e1b', '#ff5f00'], Snapchat: ['#fff', '#000'],
  Spotify: ['#1ed760'], LinkedIn: ['#0A66C2'], Messenger: ['#0866ff'], Canva: ['#00c4cc', '#7d2ae7'],
}

test('all the logos are there, each once, in both themes', () => {
  for (const light of [true, false]) {
    const logos = branchLogos(light), names = logos.map(l => l.name)
    assert.deepEqual(names.slice(0, FIRST.length), FIRST)
    for (const n of ['Claude', 'Gemini', 'Wix', 'Mistral AI', 'Hugging Face', 'Google Flow', 'Meta AI', 'NVIDIA']) assert.ok(names.includes(n), n)
    assert.equal(new Set(names).size, names.length)
    assert.equal(new Set(logos.map(l => l.svg)).size, logos.length)
    for (const l of logos) {
      assert.match(l.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="128" height="128" viewBox="[^"]+">/, l.name)
      assert.match(l.glow, /^#[0-9a-f]{6}$/, l.name)
      assert.doesNotMatch(l.svg, /INK|undefined|<script|href="http/, l.name)
    }
  }
})
test('a brand keeps its own colors in both themes, and black ones turn white on dark', () => {
  for (const light of [true, false]) {
    const by = Object.fromEntries(branchLogos(light).map(l => [l.name, l]))
    for (const [n, colors] of Object.entries(COLORS)) for (const c of colors) assert.ok(by[n].svg.toLowerCase().includes(c.toLowerCase()), `${n} ${c}`)
    assert.deepEqual([by.Snapchat.chip, by.Mailchimp.chip, by.PayPal.chip], ['#fffc00', '#ffe01b', '#ffffff'])
    for (const n of ['X', 'TikTok', 'GitHub', 'Apple', 'ChatGPT', 'Square']) assert.equal(by[n].glow, light ? '#000000' : '#ffffff', n)
  }
})
