import {useCallback, useEffect, useState} from 'react';
import {Navigate, Route, Routes, useLocation, useNavigate} from 'react-router-dom';
import {AppShell} from '@astryxdesign/core/AppShell';
import {SideNav, SideNavHeading, SideNavItem, SideNavSection} from '@astryxdesign/core/SideNav';
import {Button} from '@astryxdesign/core/Button';
import {Center} from '@astryxdesign/core/Center';
import {Spinner} from '@astryxdesign/core/Spinner';
import {
  Banknote, CalendarClock, FileText, LayoutDashboard, LogOut, MessageCircleQuestion, Settings, UserRound, Users, Wallet,
} from 'lucide-react';
import {api, type Usuario} from './api';
import Login from './pages/Login';
import EmConstrucao from './pages/EmConstrucao';
import Configuracoes from './pages/Configuracoes';
import MeuPerfil from './pages/MeuPerfil';
import Editais from './pages/Editais';
import Recebido from './pages/Recebido';
import Participacao from './pages/Participacao';
import Clientes from './pages/Clientes';
import Cliente from './pages/Cliente';
import VisaoGeral from './pages/VisaoGeral';
import Pendencias from './pages/Pendencias';
import Acompanhamento from './pages/Acompanhamento';
import Investidores from './pages/Investidores';
import Investidor from './pages/Investidor';
import Projeto from './pages/Projeto';
import Financeiro from './pages/Financeiro';

type Item = {caminho: string; rotulo: string; icone: any; etapa: string; descricao: string; admin?: boolean};

const OPERACAO: Item[] = [
  {caminho: '/', rotulo: 'Visão geral', icone: LayoutDashboard, etapa: 'E3',
    descricao: 'Gráficos de editais para analisar, pendências atrasadas e serviços prioritários.'},
  {caminho: '/editais', rotulo: 'Editais', icone: FileText, etapa: 'E1 e E2',
    descricao: 'Participações por cliente e a vista Recebidos (o que chega do Drive), com busca, filtros e a ficha completa do edital.'},
  {caminho: '/acompanhamento', rotulo: 'Acompanhamento', icone: CalendarClock, etapa: 'E3',
    descricao: 'Agenda por dia e Kanban por situação, com sessões, prazos oficiais e tarefas internas.'},
  {caminho: '/clientes', rotulo: 'Clientes', icone: Users, etapa: 'E1',
    descricao: 'Empresas atendidas, documentos reutilizáveis e atalho para os editais de cada uma.'},
  {caminho: '/investidores', rotulo: 'Investidores', icone: Wallet, etapa: 'E4',
    descricao: 'Carteira de investidores, projetos em avaliação e aportes confirmados por edital.'},
];
const ADMIN: Item[] = [
  {caminho: '/financeiro', rotulo: 'Financeiro', icone: Banknote, etapa: 'E5', admin: true,
    descricao: 'Caixa da Olivia, mensalidades, inadimplência, resultado das licitações e aportes.'},
];

export default function App() {
  const [usuario, setUsuario] = useState<Usuario | null | undefined>(undefined);
  const navegar = useNavigate();
  const local = useLocation();

  const carregar = useCallback(() => {
    api<Usuario>('GET', '/api/eu').then(setUsuario).catch(() => setUsuario(null));
  }, []);

  useEffect(() => {
    carregar();
    const expirou = () => setUsuario(null);
    window.addEventListener('olivia:sessao-expirada', expirou);
    return () => window.removeEventListener('olivia:sessao-expirada', expirou);
  }, [carregar]);

  if (usuario === undefined) {
    return (
      <Center axis="both" padding={6} style={{minHeight: '100%'}}>
        <Spinner label="Carregando" />
      </Center>
    );
  }
  if (!usuario) {
    return <Login aoEntrar={carregar} />;
  }

  const sair = async () => {
    await api('POST', '/api/logout').catch(() => null);
    setUsuario(null);
    navegar('/');
  };
  const ativo = (c: string) => (c === '/' ? local.pathname === '/' : local.pathname.startsWith(c));
  const admin = usuario.perfil === 'admin';

  const menu = (
    <SideNav
      aria-label="Menu principal"
      header={
        <SideNavHeading
          heading="Olivia"
          subheading={usuario.nome}
          headingHref="/"
          icon={<img src="/favicon.svg" alt="" width={24} height={24} />}
        />
      }
      footer={
        <SideNavSection title="Administração">
          {admin && ADMIN.map((i) => (
            <SideNavItem key={i.caminho} label={i.rotulo} href={i.caminho} icon={i.icone} isSelected={ativo(i.caminho)} />
          ))}
          {admin && <SideNavItem label="Configurações" href="/configuracoes" icon={Settings} isSelected={ativo('/configuracoes')} />}
          <SideNavItem label="Meu perfil" href="/perfil" icon={UserRound} isSelected={ativo('/perfil')} />
          <SideNavItem label="Sair" icon={LogOut} onClick={sair} />
        </SideNavSection>
      }>
      <SideNavSection title="Operação" isHeaderHidden>
        {OPERACAO.map((i) => (
          <SideNavItem key={i.caminho} label={i.rotulo} href={i.caminho} icon={i.icone} isSelected={ativo(i.caminho)} />
        ))}
      </SideNavSection>
    </SideNav>
  );

  return (
    <AppShell sideNav={menu} contentPadding={6} height="fill">
      <div className="olivia-pagina">
        <Routes>
          <Route path="/" element={<VisaoGeral />} />
          <Route path="/pendencias" element={<Pendencias />} />
          <Route path="/acompanhamento" element={<Acompanhamento />} />
          <Route path="/investidores" element={<Investidores />} />
          <Route path="/investidores/:id" element={<Investidor />} />
          <Route path="/investidores/projeto/:id" element={<Projeto />} />
          <Route path="/financeiro" element={admin ? <Financeiro /> : <Navigate to="/" replace />} />
          <Route path="/editais" element={<Editais />} />
          <Route path="/editais/recebidos/:id" element={<Recebido />} />
          <Route path="/editais/p/:id" element={<Participacao />} />
          <Route path="/clientes" element={<Clientes />} />
          <Route path="/clientes/:id" element={<Cliente />} />
          {[...OPERACAO, ...ADMIN].filter((i) => !['/', '/editais', '/clientes', '/acompanhamento', '/investidores', '/financeiro'].includes(i.caminho)).map((i) => (
            <Route key={i.caminho} path={i.caminho}
              element={i.admin && !admin ? <Navigate to="/" replace /> : <EmConstrucao titulo={i.rotulo} etapa={i.etapa} descricao={i.descricao} />} />
          ))}
          <Route path="/configuracoes" element={admin ? <Configuracoes eu={usuario} /> : <Navigate to="/" replace />} />
          <Route path="/perfil" element={<MeuPerfil eu={usuario} aoMudar={carregar} />} />
          <Route path="*" element={<EmConstrucao titulo="Página não encontrada" etapa="" descricao="Use o menu ao lado para voltar." />} />
        </Routes>
      </div>
      <div className="olivia-assistente">
        <Button label="Pergunte à Olivia" variant="primary" icon={<MessageCircleQuestion size={16} />}
          onClick={() => alert('O assistente chega na etapa E6, depois que os dados estiverem no sistema.')} />
      </div>
    </AppShell>
  );
}
