import { CalendarDays, Gamepad2, House, Layers3, Store, Users } from 'lucide-react'

export const navigationItems = [
  { label: 'Inicio', to: '/', icon: House },
  { label: 'Adviento', to: '/advent-calendar', icon: CalendarDays },
  { label: 'Colección', to: '/collection', icon: Layers3 },
  { label: 'Mercado', to: '/market', icon: Store },
  { label: 'Minijuegos', to: '/games', icon: Gamepad2 },
  { label: 'Social', to: '/social', icon: Users },
]
