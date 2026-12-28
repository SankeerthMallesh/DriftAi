import ModelPanel from './ModelPanel.tsx'
import { useLocalAi } from './useLocalAi.ts'

import { readClientFlags } from '../router.ts'

const enabled = readClientFlags(import.meta.env ?? {}).localAi
export default function TeamModelPanel() {
  return enabled ? <LocalSetup /> : <p role="status">Local AI is disabled in this build. You can keep editing by hand.</p>
}

function LocalSetup() {
  const ai = useLocalAi()
  return <ModelPanel ai={ai} compact />
}
