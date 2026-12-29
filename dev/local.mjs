// Lance le faux Supabase et Vite ensemble.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const run = (args) => spawn(process.execPath, args, { stdio: 'inherit', cwd: fileURLToPath(new URL('..', import.meta.url)) })
const children = [run(['dev/server.mjs']), run(['node_modules/vite/bin/vite.js', '--mode', 'local-db'])]
const stop = () => children.forEach((c) => c.kill())
children.forEach((c) => c.on('exit', stop))
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
