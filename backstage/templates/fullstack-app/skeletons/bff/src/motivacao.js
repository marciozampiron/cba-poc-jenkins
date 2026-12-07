// Frases que aparecem nos logs do BFF (aba Kubernetes do Backstage -> pod -> logs).
export const frases = [
  'Deploy feito pelo portal, sem ticket. Bora! 🚀',
  'Pequenos commits, grandes entregas.',
  'Esteira verde, time feliz. ✅',
  'Quem testa dorme tranquilo. 😴',
  'Automatize o chato e foque no que importa.',
  'Feito é melhor que perfeito, e versionado é melhor ainda.',
  'Seu código está em produção. Respira e comemora! 🎉',
  'Cada PR é um passo, e cada passo conta. 👣',
  'Errou? Rollback em um clique. Coragem para inovar. 💡',
  'Documentação em dia é presente para o seu eu do futuro. 📚',
  'O jeito certo é o jeito mais fácil. 🛣️',
  'Segurança no caminho, não no caminho de ninguém. 🔒',
];

export function motivacao() {
  return frases[Math.floor(Math.random() * frases.length)];
}

// Uma linha por log: horario ISO, mensagem e, opcionalmente, uma frase.
export function log(message, { comFrase = false } = {}) {
  const linha = `${new Date().toISOString()} ${message}`;
  console.log(comFrase ? `${linha} | ${motivacao()}` : linha);
}
