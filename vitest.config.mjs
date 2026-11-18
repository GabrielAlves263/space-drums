// Config própria do vitest (sem os plugins React/Tailwind do app). Os testes rodam em node.
// O script `npm test` usa `--root .`: no Windows o cwd do shell pode vir com o drive
// em maiúscula (D:) e o vitest carrega o runner duas vezes ("reading 'config'").
export default {
  resolve: { alias: { '@': `${import.meta.dirname}/src` } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
}
