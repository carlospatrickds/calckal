# Calculadora de Déficit Calórico

PWA para uma casa registrar refeições (por foto ou digitando) e peso, com meta individual e substituições.

- Cada pessoa tem login, meta e porções próprias. Os membros veem os dados uns dos outros, mas só editam os seus.
- Lista de alimentos da casa, com trocas de mesmas calorias e aviso quando a proteína cai.
- Despensa da casa, preenchida à mão, por prints/fotos ou pelo JSON de alimentos do Despensa-ai (sem IA; o arquivo sempre substitui a despensa inteira); as trocas mostram primeiro o que há em casa.
- Registro por foto, por gravação de voz (até 2 minutos, com pausa), por relato escrito ("comi 2 pães com ovo") ou pela lista. A IA identifica e estima o peso; as calorias vêm da tabela da casa quando o alimento está nela.
- Cadastro de pratos por voz ou texto: a IA monta uma ou várias opções numeradas e a pessoa confirma antes de gravar.
- Pratos prontos da casa, com ingredientes medidos e modo de preparo; cada pessoa escolhe a própria porção ao registrar.
- Alergias por pessoa: um filtro por palavras no app (`allergy.js`) tira os itens das trocas e sugestões e avisa nos registros. Não lê ingredientes nem contaminação cruzada.
- Resto do dia: tudo o que sobrou da meta é dividido entre as refeições em aberto (cada uma com pelo menos 60% do tamanho normal). As sem registro ficam reservadas até a pessoa registrar ou marcar "Não comi".
- Sugestão de refeição: a IA combina o que há na despensa com o que a pessoa costuma comer naquela refeição (últimos 30 dias), e o app ajusta as porções à meta de cada um.
- Pedidos livres à IA ("monte um café da manhã com o que temos"): ela escolhe os alimentos, o app calcula as porções pela meta e filtra alergias. A conversa não é salva.
- Resumo de 7 dias calculado pelo app; a IA só comenta os números.
- IA (OpenAI, via Supabase Edge Function) para foto de refeição, rótulo e leitura da semana. Nenhuma foto é guardada no Supabase.

**Não é uma aplicação clínica validada.** Estimativas por foto não medem o peso real dos alimentos nem substituem rótulo, balança ou avaliação nutricional.

## Ver funcionando agora

Com os dois campos de `config.js` vazios, o app abre em modo demonstração (dados fictícios, nada é salvo):

    npm run dev      # http://localhost:8080
    npm test         # cálculo e função de análise (Node 22.18+)

`tests/rls.sql` testa as permissões num Postgres local vazio. Não rode no projeto real.

## 1. Supabase

1. Crie ou escolha um projeto. Se o projeto já tiver outro app, confira antes se não existem tabelas com os nomes `profiles`, `weights`, `meals`, `meal_items`, `foods`, `pantry_items`, `household_members` ou `analysis_usage`.
2. Execute, em ordem, os arquivos de `supabase/migrations` no SQL Editor.
3. Em Authentication, deixe o login por e-mail ativo, a senha mínima em 8 caracteres e cadastre a URL do app em URL Configuration (Site URL e Redirect URLs).
4. Com a Supabase CLI:

       supabase login
       supabase link --project-ref SEU_PROJETO
       supabase secrets set OPENAI_API_KEY=sua_chave
       supabase secrets set ALLOWED_ORIGIN=https://carlospatrickds.github.io
       supabase functions deploy analyze-meal

Opcionais: `OPENAI_MODEL` e `OPENAI_TRANSCRIBE_MODEL` (padrão `gpt-transcribe`). O modelo padrão é `gpt-6-luna`, porque a OpenAI desliga o `gpt-4.1-mini` em 14/01/2027.

A chave da OpenAI fica só no servidor. Defina também um limite de gasto no painel da OpenAI.

5. Crie os usuários em Authentication > Users, desative novos cadastros e libere cada um no SQL Editor:

       insert into public.household_members (user_id, name)
       select id, 'Nome' from auth.users where email = 'email@exemplo.com';

   Quem não está em `household_members` não vê nem grava nada, mesmo que tenha conta.

## 2. Frontend

1. Preencha `config.js` com a URL e a chave **publishable** (`sb_publishable_...`), nunca a secret/service_role.
2. O GitHub Pages publica a pasta principal da `main` (Settings > Pages > Deploy from a branch > main, / (root)) em https://carlospatrickds.github.io/calckal/. O `index.html` fica na raiz.
3. Para instalar: no iPhone, Compartilhar > Adicionar à Tela de Início; no Android, menu > Instalar app.

## Travas da meta

- Menor de 18 anos: sem meta.
- Gravidez, lactação, transtorno alimentar, doença ou remédio que afete o peso: sem meta. O app guarda só uma marca, sem perguntar qual é o caso.
- IMC abaixo de 20: manutenção, nunca déficit. Abaixo de 18,5, também um alerta.
- O plano (quilos e prazo) vira déficit diário a 7.700 kcal por kg, com teto de 20% do gasto e 500 kcal. Se passar do limite, o app mostra a estimativa realista.
- Meta nunca abaixo da TMB nem de 1.200 kcal (mulheres) ou 1.500 kcal (homens).

São escolhas conservadoras de projeto. Peça a revisão de um nutricionista antes de abrir ao público.

## Limite de uso

São 40 usos de IA (foto, gravação, relato, rótulo, despensa, sugestão, pergunta ou semana) por usuário por dia, contadas no banco. Para mudar, altere `v_limit` em `consume_analysis`.

## Antes de abrir ao público

- Política de privacidade (LGPD): peso e alimentação são dados de saúde, e a foto passa pela OpenAI.
- Exclusão da conta: "Apagar meus dados" remove perfil, pesagens e refeições, mas o login e o contador de análises continuam.
- SMTP próprio no Supabase: o envio de e-mail embutido tem limite baixo.
- Fonte dos alimentos: TACO (NEPA/UNICAMP), IBGE e rótulos, na coluna `source` de `foods`.
