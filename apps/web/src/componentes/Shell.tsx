import { type Permissao, ROTULOS_PAPEL, senhaSchema } from '@loja/shared';
import {
  AppShell,
  Badge,
  Burger,
  Button,
  Group,
  Menu,
  Modal,
  NavLink,
  PasswordInput,
  Select,
  Stack,
  Text,
  UnstyledButton,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDisclosure } from '@mantine/hooks';
import {
  IconAdjustmentsHorizontal,
  IconArrowBackUp,
  IconBox,
  IconBrush,
  IconCash,
  IconCategory,
  IconChartBar,
  IconChecklist,
  IconChevronDown,
  IconClipboardList,
  IconCreditCard,
  IconDeviceMobile,
  IconFileSpreadsheet,
  IconKey,
  IconLogout,
  IconPackage,
  IconPackageExport,
  IconPackageImport,
  IconReceipt,
  IconSearch,
  IconShoppingCart,
  IconStack2,
  IconTag,
  IconTruck,
} from '@tabler/icons-react';
import { Link, Outlet, useLocation } from 'react-router';
import { api } from '../api/cliente';
import { useResumoReposicao } from '../api/reposicao';
import { useLogout, useSessaoAtiva, useTrocarLoja } from '../sessao/sessao';
import { useMutacao } from './avisos';

interface Item {
  para: string;
  rotulo: string;
  icone: typeof IconSearch;
  permissao: Permissao;
}

const PRINCIPAIS: Item[] = [
  { para: '/', rotulo: 'Consulta', icone: IconSearch, permissao: 'catalogo.consultar' },
  { para: '/produtos', rotulo: 'Produtos', icone: IconPackage, permissao: 'catalogo.consultar' },
  {
    para: '/fornecedores',
    rotulo: 'Fornecedores',
    icone: IconTruck,
    permissao: 'cadastros.gerenciar',
  },
  {
    para: '/relatorios',
    rotulo: 'Relatórios',
    icone: IconChartBar,
    permissao: 'relatorios.consultar',
  },
];

const VENDAS: Item[] = [
  { para: '/vendas/nova', rotulo: 'Vender', icone: IconCash, permissao: 'vendas.registrar' },
  { para: '/vendas', rotulo: 'Vendas', icone: IconReceipt, permissao: 'vendas.registrar' },
  {
    para: '/devolucoes',
    rotulo: 'Trocas e devoluções',
    icone: IconArrowBackUp,
    permissao: 'vendas.registrar',
  },
];

const REPOSICAO = '/estoque/reposicao';

const ESTOQUE: Item[] = [
  {
    para: REPOSICAO,
    rotulo: 'Reposição',
    icone: IconShoppingCart,
    permissao: 'estoque.consultar',
  },
  {
    para: '/estoque/entradas',
    rotulo: 'Entradas',
    icone: IconPackageImport,
    permissao: 'estoque.consultar',
  },
  {
    para: '/estoque/saidas',
    rotulo: 'Saídas',
    icone: IconPackageExport,
    permissao: 'estoque.consultar',
  },
  {
    para: '/etiquetas',
    rotulo: 'Etiquetas',
    icone: IconTag,
    permissao: 'etiquetas.imprimir',
  },
  {
    para: '/estoque/inventarios',
    rotulo: 'Inventários',
    icone: IconClipboardList,
    permissao: 'estoque.consultar',
  },
  {
    para: '/estoque/importar',
    rotulo: 'Importar planilha',
    icone: IconFileSpreadsheet,
    permissao: 'estoque.movimentar',
  },
  {
    para: '/estoque/minimo-maximo',
    rotulo: 'Mínimo e máximo',
    icone: IconAdjustmentsHorizontal,
    permissao: 'estoque.movimentar',
  },
  {
    para: '/estoque/conferencia',
    rotulo: 'Conferência',
    icone: IconChecklist,
    permissao: 'estoque.movimentar',
  },
];

const CADASTROS: Item[] = [
  {
    para: '/cadastros/categorias',
    rotulo: 'Categorias e tipos',
    icone: IconCategory,
    permissao: 'catalogo.consultar',
  },
  {
    para: '/cadastros/aparelhos',
    rotulo: 'Aparelhos',
    icone: IconDeviceMobile,
    permissao: 'catalogo.consultar',
  },
  { para: '/cadastros/marcas', rotulo: 'Marcas', icone: IconTag, permissao: 'catalogo.consultar' },
  { para: '/cadastros/cores', rotulo: 'Cores', icone: IconBrush, permissao: 'catalogo.consultar' },
  {
    para: '/cadastros/materiais',
    rotulo: 'Materiais',
    icone: IconStack2,
    permissao: 'catalogo.consultar',
  },
  {
    para: '/cadastros/formas-pagamento',
    rotulo: 'Formas de pagamento',
    icone: IconCreditCard,
    permissao: 'cadastros.gerenciar',
  },
];

export function Shell() {
  const sessao = useSessaoAtiva();
  const [menuAberto, menu] = useDisclosure();
  const [senhaAberta, senha] = useDisclosure();
  const { pathname } = useLocation();
  const logout = useLogout();
  const trocarLoja = useTrocarLoja();
  const pode = (p: Permissao) => sessao.permissoes.includes(p);
  const reposicao = useResumoReposicao();
  const emFalta = reposicao.data ? reposicao.data.semEstoque + reposicao.data.baixo : 0;
  // Item ativo: o de caminho mais específico ("/vendas/nova" marca Vender, não Vendas).
  const casa = (para: string) =>
    para === '/' ? pathname === '/' : pathname === para || pathname.startsWith(`${para}/`);
  const ativo = [...PRINCIPAIS, ...VENDAS, ...ESTOQUE, ...CADASTROS]
    .filter((i) => casa(i.para))
    .sort((a, b) => b.para.length - a.para.length)[0]?.para;

  const link = (i: Item) => (
    <NavLink
      key={i.para}
      component={Link}
      to={i.para}
      label={i.rotulo}
      leftSection={<i.icone size={18} />}
      rightSection={
        i.para === REPOSICAO && emFalta > 0 ? (
          <Badge
            size="sm"
            color={reposicao.data!.semEstoque > 0 ? 'red' : 'orange'}
            variant="filled"
            aria-label={`${emFalta} ${emFalta === 1 ? 'item' : 'itens'} em falta`}
          >
            {emFalta}
          </Badge>
        ) : undefined
      }
      active={i.para === ativo}
      onClick={menu.close}
    />
  );

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 230, breakpoint: 'sm', collapsed: { mobile: !menuAberto } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={menuAberto} onClick={menu.toggle} hiddenFrom="sm" size="sm" />
            <IconBox size={22} />
            <Text fw={700} truncate>
              {sessao.empresa.nome}
            </Text>
          </Group>
          <Group gap="sm" wrap="nowrap">
            {sessao.lojas.length > 1 ? (
              <Select
                aria-label="Loja"
                size="xs"
                w={180}
                placeholder="Escolha a loja"
                data={sessao.lojas.map((l) => ({ value: l.id, label: `${l.codigo} — ${l.nome}` }))}
                value={sessao.lojaAtiva?.id ?? null}
                onChange={(id) => id && trocarLoja.mutate(id)}
                allowDeselect={false}
              />
            ) : (
              <Text size="sm" c="dimmed" visibleFrom="xs">
                {sessao.lojaAtiva?.nome}
              </Text>
            )}
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <UnstyledButton>
                  <Group gap={4} wrap="nowrap">
                    <Text size="sm" truncate maw={160}>
                      {sessao.usuario.nome}
                    </Text>
                    <IconChevronDown size={14} />
                  </Group>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>
                  {sessao.usuario.email} · {ROTULOS_PAPEL[sessao.usuario.papel]}
                </Menu.Label>
                <Menu.Item leftSection={<IconKey size={16} />} onClick={senha.open}>
                  Trocar senha
                </Menu.Item>
                <Menu.Item
                  color="red"
                  leftSection={<IconLogout size={16} />}
                  onClick={() => logout.mutate()}
                >
                  Sair
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        {PRINCIPAIS.filter((i) => pode(i.permissao)).map(link)}
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="md" mb={4} px="sm">
          Vendas
        </Text>
        {VENDAS.filter((i) => pode(i.permissao)).map(link)}
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="md" mb={4} px="sm">
          Estoque
        </Text>
        {ESTOQUE.filter((i) => pode(i.permissao)).map(link)}
        <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt="md" mb={4} px="sm">
          Cadastros
        </Text>
        {CADASTROS.filter((i) => pode(i.permissao)).map(link)}
      </AppShell.Navbar>

      <AppShell.Main>
        <Outlet />
      </AppShell.Main>

      <Modal opened={senhaAberta} onClose={senha.close} title="Trocar senha">
        {senhaAberta && <FormTrocarSenha aoConcluir={senha.close} />}
      </Modal>
    </AppShell>
  );
}

function FormTrocarSenha({ aoConcluir }: { aoConcluir: () => void }) {
  const form = useForm({
    initialValues: { senhaAtual: '', novaSenha: '', confirmacao: '' },
    validate: {
      senhaAtual: (v) => (v ? null : 'Informe a senha atual'),
      novaSenha: (v) => senhaSchema.safeParse(v).error?.issues[0]?.message ?? null,
      confirmacao: (v, valores) => (v === valores.novaSenha ? null : 'As senhas não conferem'),
    },
  });
  const trocar = useMutacao(
    (v: { senhaAtual: string; novaSenha: string }) =>
      api<void>('/auth/senha', { metodo: 'PUT', corpo: v }),
    { sucesso: 'Senha alterada. As outras sessões foram encerradas.', aoConcluir },
  );
  return (
    <form
      onSubmit={form.onSubmit(({ senhaAtual, novaSenha }) =>
        trocar.mutate({ senhaAtual, novaSenha }),
      )}
    >
      <Stack>
        <PasswordInput label="Senha atual" {...form.getInputProps('senhaAtual')} />
        <PasswordInput label="Nova senha" {...form.getInputProps('novaSenha')} />
        <PasswordInput label="Confirme a nova senha" {...form.getInputProps('confirmacao')} />
        <Button type="submit" loading={trocar.isPending}>
          Salvar
        </Button>
      </Stack>
    </form>
  );
}
