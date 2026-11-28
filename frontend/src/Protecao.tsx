import {Component, type ReactNode} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/Layout';

/** Se uma página quebrar, mostra o aviso no lugar dela (o menu continua funcionando) em vez de deixar a tela em branco. */
export default class Protecao extends Component<{chave: string; children: ReactNode}, {erro: string | null; chave: string}> {
  state = {erro: null as string | null, chave: this.props.chave};
  static getDerivedStateFromError(e: Error) { return {erro: e?.message || 'erro desconhecido'}; }
  static getDerivedStateFromProps(p: {chave: string}, s: {erro: string | null; chave: string}) {
    return p.chave !== s.chave ? {erro: null, chave: p.chave} : null;
  }
  componentDidCatch(e: Error) { console.error('Olivia: página quebrou', e); }
  render() {
    if (!this.state.erro) return this.props.children;
    return (
      <Banner status="error" title="Esta tela teve um erro e não pôde ser exibida." container="card">
        <HStack gap={2} wrap="wrap">
          <Button label="Recarregar a página" variant="primary" onClick={() => window.location.reload()} />
          <Button label="Ir para a Visão geral" onClick={() => { window.location.href = '/'; }} />
        </HStack>
        <p style={{marginTop: 8, fontSize: 12, opacity: 0.7}}>Detalhe técnico: {this.state.erro}</p>
      </Banner>
    );
  }
}
