import { Coins, Store } from 'lucide-react'
import { useHomeData } from '../home/useHomeData'
import { AuctionPanel } from './AuctionPanel'

export function MarketPage() {
  const { data: homeData } = useHomeData()

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
            <Store aria-hidden="true" className="h-4 w-4" />
            Subastas entre jugadores
          </p>
          <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Mercado</h1>
        </div>
        <span className="inline-flex items-center gap-2 border-2 border-black bg-panel px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000]">
          <Coins aria-hidden="true" className="h-4 w-4 text-amber-200" />
          {Number(homeData?.wallet.coins ?? 0).toLocaleString('es-MX')} monedas
        </span>
      </div>

      <AuctionPanel standalone />
    </div>
  )
}
