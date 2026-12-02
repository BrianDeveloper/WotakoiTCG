import { Gamepad2, House, UserRound, Layers3, Store } from 'lucide-react'

export const navigationItems = [
  { label: 'Inicio', to: '/', icon: House },
  { label: 'Colección', to: '/collection', icon: Layers3 },
  { label: 'Mercado', to: '/market', icon: Store },
  { label: 'Minijuegos', to: '/games', icon: Gamepad2 },
  { label: 'Perfil', to: '/profile', icon: UserRound },
]
