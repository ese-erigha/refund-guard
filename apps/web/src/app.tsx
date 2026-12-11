import { AppShell } from './shell/app-shell.tsx'
import { HomeScreen } from './screens/home-screen.tsx'

export function App() {
  return (
    <AppShell>
      <HomeScreen />
    </AppShell>
  )
}
