import {VStack} from '@astryxdesign/core/Layout';
import {Heading} from '@astryxdesign/core/Text';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Hammer} from 'lucide-react';

export default function EmConstrucao({titulo, etapa, descricao}: {titulo: string; etapa: string; descricao: string}) {
  return (
    <VStack gap={6} hAlign="stretch">
      <Heading level={1}>{titulo}</Heading>
      <EmptyState
        icon={<Hammer size={32} />}
        title={etapa ? `Chega na etapa ${etapa}` : titulo}
        description={descricao}
      />
    </VStack>
  );
}
