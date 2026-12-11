import type { ItemCatalogoDto } from '@loja/shared';
import { Combobox, Group, Loader, Text, TextInput, useCombobox } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconBarcode } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { buscarItens, descricaoItem, type ItemEscolhido, paraItemEscolhido } from '../api/estoque';
import { avisarErro } from './avisos';

interface Props {
  aoEscolher: (item: ItemEscolhido) => void;
  rotulo?: string;
  autoFocus?: boolean;
}

/**
 * Escolha de SKU para entradas, saídas e contagens. Funciona com leitor de código de barras:
 * o leitor "digita" o código e aperta Enter — se o código for de um item só, ele entra direto
 * e o campo fica pronto para a próxima leitura. Digitando texto, aparece a lista para escolher.
 */
export function SeletorItem({ aoEscolher, rotulo, autoFocus }: Props) {
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() });
  const [texto, setTexto] = useState('');
  const [busca] = useDebouncedValue(texto.trim(), 250);
  const [procurando, setProcurando] = useState(false);
  const consulta = useQuery({
    queryKey: ['estoque', 'seletor', busca],
    queryFn: () => buscarItens(busca),
    enabled: busca.length >= 2,
    placeholderData: keepPreviousData,
  });
  const itens = texto.trim().length >= 2 ? (consulta.data?.itens ?? []) : [];

  const escolher = (item: ItemCatalogoDto) => {
    aoEscolher(paraItemEscolhido(item));
    setTexto('');
    combobox.closeDropdown();
  };

  /**
   * Enter sem item marcado na lista: procura pelo código exato (leitor) ou resultado único.
   * O campo é liberado na hora, para a próxima leitura não se misturar com esta nem ser apagada
   * quando esta terminar; o texto só volta se precisar escolher na lista (e o campo estiver vazio).
   */
  const confirmar = async () => {
    const t = texto.trim();
    if (!t) return;
    setTexto('');
    const devolverTexto = () => setTexto((atual) => (atual === '' ? t : atual));
    setProcurando(true);
    try {
      const r = await buscarItens(t, 10);
      const codigo = t.replace(/\s/g, '').toUpperCase();
      const exato =
        r.itens.find((i) => i.sku === codigo || i.codigosBarras.some((c) => c.codigo === codigo)) ??
        (r.itens.length === 1 ? r.itens[0] : undefined);
      if (exato) {
        aoEscolher(paraItemEscolhido(exato));
      } else if (r.itens.length === 0) {
        devolverTexto();
        avisarErro(new Error(`Nenhum item encontrado para "${t}".`));
      } else {
        devolverTexto();
        combobox.openDropdown();
      }
    } catch (e) {
      devolverTexto();
      avisarErro(e);
    } finally {
      setProcurando(false);
    }
  };

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={(id) => {
        const item = itens.find((i) => i.id === id);
        if (item) escolher(item);
      }}
    >
      <Combobox.Target>
        <TextInput
          label={rotulo}
          aria-label={rotulo ?? 'Adicionar item'}
          placeholder="Código de barras, SKU ou produto"
          leftSection={<IconBarcode size={16} />}
          rightSection={procurando || consulta.isFetching ? <Loader size="xs" /> : null}
          value={texto}
          autoFocus={autoFocus}
          onChange={(e) => {
            setTexto(e.currentTarget.value);
            combobox.openDropdown();
            combobox.resetSelectedOption();
          }}
          onFocus={() => combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && combobox.getSelectedOptionIndex() < 0) {
              e.preventDefault();
              void confirmar();
            }
          }}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={itens.length === 0}>
        <Combobox.Options mah={340} style={{ overflowY: 'auto' }}>
          {itens.map((i) => (
            <Combobox.Option value={i.id} key={i.id}>
              <Group justify="space-between" wrap="nowrap" gap="sm">
                <div>
                  <Text size="sm">{descricaoItem(i)}</Text>
                  <Text size="xs" c="dimmed" ff="monospace">
                    {i.sku}
                  </Text>
                </div>
                {i.estoque && (
                  <Text
                    size="xs"
                    c={i.estoque.quantidade > 0 ? 'dimmed' : 'red'}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    {i.estoque.quantidade} em estoque
                  </Text>
                )}
              </Group>
            </Combobox.Option>
          ))}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  );
}
