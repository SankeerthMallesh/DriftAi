# What the configured AI models require

Checked 27 December 2026 on each model's public page. This is a plain reading, not legal advice.
Customers see Spark, Flow and Deep, in business chat and in the website builder. They never see a model's name, except the Llama credit below.

| Used for | Model | Licence shown on its page | What Drift must show customers |
|---|---|---|---|
| Chat: Deep (`quick`), photos | google/gemma-4-26B-A4B-it | Apache-2.0 | Nothing |
| Chat: backup for Deep and Flow | zai-org/GLM-4.7-Flash | MIT | Nothing |
| Chat: Flow (`balanced`), backup for Spark; website builder: Deep | openai/gpt-oss-20b | Apache-2.0 | Nothing |
| Chat: Spark (`deep`); website builder: Spark, and Flow when it runs on Groq | openai/gpt-oss-120b | Apache-2.0 | Nothing |
| Voice to text | openai/whisper-large-v3-turbo | MIT | Nothing |
| Pictures for websites | black-forest-labs/FLUX.1-schnell | Apache-2.0 | Nothing |
| Website builder: Flow on Cloudflare | Qwen/Qwen2.5-Coder-32B-Instruct | Apache-2.0 | Nothing |
| Website builder: "Alternative" | meta-llama/Llama-3.3-70B-Instruct | Llama 3.3 Community License | **"Built with Llama", visible** |
| On-device builder option | Qwen3.5-9B, Qwen3.5-4B and Qwen2.5-1.5B (as recorded in `modelRegistry.ts`) | Apache-2.0 | Nothing |

- Apache-2.0 and MIT ask for their notices when you hand out copies of the model. In chat, Cloudflare runs the model and
  Drift hands out no copy, so I found nothing that has to appear on the chat screen.
- Llama's licence asks for "Built with Llama" on a related website, screen, about page or documentation
  (section 1.b.i, https://github.com/meta-llama/llama-models/blob/main/models/llama3_3/LICENSE).
  The website builder shows that line in its list, under the message box while that model is on, and for the
  free Cloudflare route if it is ever set to Llama (`server/intelligence/freeChat.js`). Business chat never uses it.
  Remove the model from `server/intelligence/workersAi/models.js` and `freeChat.js` and the line disappears by itself.
- Not checked yet: the smaller on-device models listed in `modelRegistry.ts`, and the service terms of Cloudflare, Groq and Google.
