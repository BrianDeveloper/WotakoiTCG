export type GuidePageId =
  | 'index'
  | 'home'
  | 'banners'
  | 'collection'
  | 'market'
  | 'minigames'
  | 'social'
  | 'advent'
  | 'profile'
  | 'admin'

export type GuideIconKey =
  | 'home'
  | 'sparkles'
  | 'layers'
  | 'store'
  | 'gamepad'
  | 'users'
  | 'calendar'
  | 'user'
  | 'settings'
  | 'shield'
  | 'ticket'
  | 'history'
  | 'star'
  | 'bug'
  | 'gift'
  | 'clock'
  | 'coins'
  | 'heart'
  | 'image'
  | 'palette'
  | 'swords'

export type GuideTone = 'violet' | 'cyan' | 'amber' | 'rose' | 'emerald' | 'sky'

export type GuideSection = {
  title: string
  body: string
  bullets?: string[]
  icon?: GuideIconKey
  tone?: GuideTone
}

export type GuidePage = {
  id: Exclude<GuidePageId, 'index'>
  eyebrow: string
  title: string
  summary: string
  icon: GuideIconKey
  tone: GuideTone
  sections: GuideSection[]
}

export const guidePages: readonly GuidePage[] = [
  {
    id: 'home',
    eyebrow: 'Vista general',
    title: 'Inicio y economía',
    summary: 'Tu centro diario: tickets, monedas, recompensas y accesos rápidos.',
    icon: 'home',
    tone: 'violet',
    sections: [
      {
        title: 'Drop de tickets',
        body: 'Los tickets aparecen con el tiempo y se acumulan hasta un máximo. Reclámalos antes de alcanzar el límite diario.',
        icon: 'ticket',
        tone: 'amber',
        bullets: [
          'El intervalo y el máximo visible dependen de la configuración del servidor.',
          'El límite diario se reinicia según la configuración del club.',
        ],
      },
      {
        title: 'Regalo diario y misiones',
        body: 'Reclama el regalo de cada 24 horas y completa misiones diarias para recibir tickets o monedas.',
        icon: 'gift',
        tone: 'emerald',
        bullets: [
          'Las misiones muestran su recompensa antes de reclamarla.',
          'Si una recompensa no está disponible, revisa el requisito o vuelve más tarde.',
        ],
      },
      {
        title: 'Wallet e historial',
        body: 'La cabecera muestra tus tickets y monedas. El historial conserva tus tiradas recientes para revisar resultados.',
        icon: 'history',
        tone: 'cyan',
      },
    ],
  },
  {
    id: 'banners',
    eyebrow: 'Tiradas',
    title: 'Banners, rarezas y pity',
    summary: 'Cómo funcionan las tiradas, la jerarquía de rarezas y las garantías.',
    icon: 'sparkles',
    tone: 'violet',
    sections: [
      {
        title: 'Tipos de banner',
        body: 'El banner permanente está siempre disponible. Los banners limitados tienen su propio pool, duración y a veces moneda de evento.',
        icon: 'sparkles',
        tone: 'violet',
        bullets: [
          'Cada banner indica su coste en tickets y las cartas destacadas.',
          'Revisa el pool antes de tirar si buscas una carta concreta.',
        ],
      },
      {
        title: 'Rarezas y jerarquía',
        body: 'La colección usa cinco rarezas: C (común), R (rara), SR (épica), SSR (legendaria) y UR (mítica). A mayor rareza, mayor valor y un marco visual más intenso.',
        icon: 'star',
        tone: 'amber',
        bullets: [
          'C < R < SR < SSR < UR.',
          'Los colores de rareza de las cartas no cambian con las preferencias de acento.',
        ],
      },
      {
        title: 'Pity SR, SSR y UR',
        body: 'Los contadores bajo cada banner muestran tu progreso hacia una garantía. El soft pity puede aumentar la probabilidad antes del umbral; al alcanzar el umbral se garantiza la rareza.',
        icon: 'clock',
        tone: 'cyan',
        bullets: [
          'El progreso puede ser por banner o compartido, según la configuración.',
          'Un drop de rareza superior puede reiniciar contadores inferiores según las reglas del banner.',
        ],
      },
      {
        title: 'Tirada x1 y x10',
        body: 'Cada tirada consume tickets del banner. La opción x10 repite el coste por carta y muestra el resultado en la pantalla de revelado.',
        icon: 'ticket',
        tone: 'amber',
      },
    ],
  },
  {
    id: 'collection',
    eyebrow: 'Tu colección',
    title: 'Colección e inventario',
    summary: 'Busca, ordena y organiza tus cartas sin perder de vista duplicados y favoritas.',
    icon: 'layers',
    tone: 'cyan',
    sections: [
      {
        title: 'Buscar y filtrar',
        body: 'Busca por personaje o serie y combina filtros de transferibles, intransferibles, duplicados y favoritas. También puedes ordenar por rareza, nombre, serie o número de copias.',
        icon: 'layers',
        tone: 'cyan',
      },
      {
        title: 'Favoritas y álbumes',
        body: 'Marca cartas con la estrella para reunirlas en favoritas. Crea álbumes temáticos y usa una carta fijada para mostrarla en tu perfil.',
        icon: 'star',
        tone: 'amber',
        bullets: [
          'El showcase de favoritas y destacadas no modifica tu inventario.',
          'La carta fijada del perfil es independiente de tus álbumes.',
        ],
      },
      {
        title: 'Duplicados e intercambio',
        body: 'Los duplicados suman copias de una misma carta. Las cartas intransferibles no pueden subastarse ni participar en intercambios.',
        icon: 'swords',
        tone: 'rose',
        bullets: [
          'Puedes filtrar duplicados para revisar qué cartas repetir o intercambiar.',
          'Comprueba el estado de transferencia antes de publicar una oferta.',
        ],
      },
    ],
  },
  {
    id: 'market',
    eyebrow: 'Entre jugadores',
    title: 'Mercado y subastas',
    summary: 'Publica cartas, puja con monedas y entiende cuándo se reservan o devuelven tus fondos.',
    icon: 'store',
    tone: 'emerald',
    sections: [
      {
        title: 'Publicar una subasta',
        body: 'Elige una carta transferible, define el precio inicial y la duración. No puedes subastar cartas intransferibles ni cartas que ya tengan una oferta activa.',
        icon: 'store',
        tone: 'emerald',
      },
      {
        title: 'Ofertar y comprar',
        body: 'Al pujar, tus monedas quedan reservadas mientras lideras la subasta. Si otra persona supera tu oferta, se devuelven. La compra inmediata cierra la subasta al instante.',
        icon: 'coins',
        tone: 'amber',
      },
      {
        title: 'Retirar una subasta',
        body: 'Puedes retirar tu subasta mientras siga activa y antes de recibir ofertas. Revisa el estado y las reglas mostradas en la tarjeta antes de actuar.',
        icon: 'clock',
        tone: 'cyan',
      },
    ],
  },
  {
    id: 'minigames',
    eyebrow: 'Retos diarios',
    title: 'Minijuegos',
    summary: 'Cuatro formas de ganar monedas o tickets con límites y reinicio diario.',
    icon: 'gamepad',
    tone: 'rose',
    sections: [
      {
        title: 'Adivina el personaje',
        body: 'Tienes hasta cinco intentos. Cada fallo amplía el encuadre y desbloquea una pista progresiva. Cuanto más rápido aciertes, mejor será la recompensa.',
        icon: 'gamepad',
        tone: 'rose',
        bullets: ['Las pistas pueden incluir serie, inicial, longitud o patrón.'],
      },
      {
        title: 'Silueta Express',
        body: 'Tres rondas diarias con siluetas en negativo. Cada acierto suma monedas.',
        icon: 'sparkles',
        tone: 'violet',
      },
      {
        title: 'Memorama',
        body: 'Encuentra seis parejas en un tablero de 4 x 3 antes de que termine el límite de tiempo. Menos movimientos significan mejor recompensa.',
        icon: 'layers',
        tone: 'cyan',
      },
      {
        title: 'Trivia de series',
        body: 'Responde cinco preguntas de series distintas. Acierta dentro del tiempo para ganar monedas.',
        icon: 'star',
        tone: 'amber',
      },
      {
        title: 'Recompensas y límites',
        body: 'La pantalla muestra las recompensas ganadas hoy y el progreso de cada juego. Algunos premios pueden incluir tickets además de monedas.',
        icon: 'coins',
        tone: 'emerald',
      },
    ],
  },
  {
    id: 'social',
    eyebrow: 'Comunidad',
    title: 'Social, regalos e intercambios',
    summary: 'Conecta con otros coleccionistas y gestiona amistades, regalos e intercambios.',
    icon: 'users',
    tone: 'sky',
    sections: [
      {
        title: 'Amistades',
        body: 'Busca otros coleccionistas, envía o acepta solicitudes y revisa sus perfiles para conocer su colección.',
        icon: 'users',
        tone: 'sky',
      },
      {
        title: 'Regalos',
        body: 'Envía cartas o recursos cuando la interfaz lo permita. Revisa la confirmación antes de enviar: un regalo completado no se puede deshacer.',
        icon: 'gift',
        tone: 'emerald',
      },
      {
        title: 'Intercambios',
        body: 'Propón un intercambio y espera la confirmación de la otra persona. Las cartas intransferibles no pueden participar.',
        icon: 'swords',
        tone: 'rose',
        bullets: [
          'Ambas partes deben aceptar antes de que se muevan las cartas.',
          'Comprueba las cartas y el estado de la propuesta antes de confirmar.',
        ],
      },
    ],
  },
  {
    id: 'advent',
    eyebrow: 'Evento de diciembre',
    title: 'Calendario de Adviento',
    summary: 'Abre una casilla cada día y recupera días anteriores antes del cierre del evento.',
    icon: 'calendar',
    tone: 'rose',
    sections: [
      {
        title: 'Casillas diarias',
        body: 'El calendario tiene 31 días y se habilita según UTC. Los días anteriores del mes siguen disponibles hasta el cierre del evento.',
        icon: 'calendar',
        tone: 'rose',
      },
      {
        title: 'Recompensas',
        body: 'Cada casilla entrega un premio. Revisa tu billetera y colección después de reclamar.',
        icon: 'gift',
        tone: 'emerald',
      },
      {
        title: 'Tickets y espacio disponible',
        body: 'Si tu billetera necesita espacio para tickets, gasta algunos y vuelve a reclamar. Ninguna casilla se pierde antes del cierre del evento.',
        icon: 'ticket',
        tone: 'amber',
      },
    ],
  },
  {
    id: 'profile',
    eyebrow: 'Cuenta y soporte',
    title: 'Perfil, preferencias y reportes',
    summary: 'Personaliza tu presencia, ajusta la interfaz y envía comentarios al equipo.',
    icon: 'user',
    tone: 'violet',
    sections: [
      {
        title: 'Perfil',
        body: 'Cambia avatar, banner, about me, carta fijada y top card. Tu nombre visible también aparece en la cabecera.',
        icon: 'user',
        tone: 'violet',
      },
      {
        title: 'Preferencias visuales',
        body: 'Elige el color de acento y el patrón del fondo. Estos ajustes no modifican los colores ni los marcos de rareza de las cartas.',
        icon: 'palette',
        tone: 'cyan',
      },
      {
        title: 'Reportar bugs o sugerencias',
        body: 'Usa el botón de reporte de la esquina inferior derecha para enviar un bug o una sugerencia. Puedes adjuntar hasta tres capturas.',
        icon: 'bug',
        tone: 'rose',
        bullets: [
          'Describe qué esperabas que ocurriera y qué ocurrió realmente.',
          'No incluyas contraseñas, tokens ni datos personales en las capturas.',
        ],
      },
      {
        title: 'Guía contextual',
        body: 'Este botón de ayuda abre el tema correspondiente a la vista actual. Usa el índice para consultar cualquier otra sección.',
        icon: 'sparkles',
        tone: 'amber',
      },
    ],
  },
  {
    id: 'admin',
    eyebrow: 'Solo administradores',
    title: 'Administración',
    summary: 'Herramientas para gestionar el contenido, la economía y la comunidad del club.',
    icon: 'shield',
    tone: 'emerald',
    sections: [
      {
        title: 'Contenido y banners',
        body: 'Gestiona cartas, series, banners, pools, tasas y reglas de pity. Los cambios afectan a las tiradas y a la colección.',
        icon: 'shield',
        tone: 'emerald',
      },
      {
        title: 'Economía y eventos',
        body: 'Configura drop de tickets, regalo diario, misiones, minijuegos, calendario de Adviento y ajustes generales.',
        icon: 'coins',
        tone: 'amber',
      },
      {
        title: 'Usuarios y reportes',
        body: 'Revisa usuarios, roles y reportes con capturas. Actúa con cuidado y evita compartir información privada.',
        icon: 'bug',
        tone: 'rose',
      },
    ],
  },
]
