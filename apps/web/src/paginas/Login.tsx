import { loginSchema } from '@loja/shared';
import {
  Alert,
  Button,
  Center,
  Paper,
  PasswordInput,
  Stack,
  TextInput,
  Title,
} from '@mantine/core';
import { schemaResolver, useForm } from '@mantine/form';
import { mensagemDeErro } from '../api/cliente';
import { useLogin } from '../sessao/sessao';

export function Login() {
  const login = useLogin();
  const form = useForm({
    initialValues: { email: '', senha: '' },
    validate: schemaResolver(loginSchema, { sync: true }),
  });

  return (
    <Center mih="100vh" bg="gray.0">
      <Paper withBorder shadow="sm" p="xl" w={380}>
        <form onSubmit={form.onSubmit((dados) => login.mutate(dados))}>
          <Stack>
            <Title order={3}>Entrar</Title>
            {login.isError && <Alert color="red">{mensagemDeErro(login.error)}</Alert>}
            <TextInput
              label="E-mail"
              type="email"
              autoComplete="username"
              autoFocus
              {...form.getInputProps('email')}
            />
            <PasswordInput
              label="Senha"
              autoComplete="current-password"
              {...form.getInputProps('senha')}
            />
            <Button type="submit" loading={login.isPending}>
              Entrar
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
