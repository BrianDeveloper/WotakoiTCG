import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'

const currentDirectory = fileURLToPath(new URL('.', import.meta.url))
dotenv.config({ path: resolve(currentDirectory, '../../../.env') })
dotenv.config({ path: resolve(process.cwd(), '../.env'), override: false })

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  CLIENT_ORIGIN: z.string().url(),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
})

export const env = envSchema.parse(process.env)
