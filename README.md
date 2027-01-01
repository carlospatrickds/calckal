# Calculadora de Déficit Calórico

PWA para registrar refeições (por foto ou digitando) e pesagens, com estimativa de gasto calórico.

- TMB por Mifflin-St Jeor, gasto estimado e meta com travas de segurança.
- Análise de foto pela OpenAI Responses API, numa Supabase Edge Function.
- Conferência e edição dos alimentos antes de salvar.
- Perfil, refeições e pesagens no Supabase, com acesso restrito ao próprio usuário (RLS).
- A foto é processada em memória e não é guardada no Supabase.

**Não é uma aplicação clínica validada.** Estimativas por foto não medem o peso real dos alimentos nem substituem rótulo, balança ou avaliação nutricional.

## Ver funcionando agora

Com `public/config.js` vazio, o app abre em modo demonstração (dados fictícios, nada é salvo):

    npm run dev      # http://localhost:8080
    npm test         # cálculo e função de análise (Node 22.18+)

`tests/rls.sql` testa as permissões num Postgres local vazio. Não rode no projeto real.

## 1. Supabase

1. Crie ou escolha um projeto. Se o projeto já tiver outro app, confira antes se não existem tabelas com os nomes `profiles`, `weights`, `meals`, `meal_items` ou `analysis_usage`.
2. Execute `supabase/migrations/0001_initial_schema.sql` no SQL Editor.
3. Em Authentication, deixe o login por e-mail ativo, a senha mínima em 8 caracteres e cadastre a URL do app em URL Configuration (Site URL e Redirect URLs).
4. Com a Supabase CLI:

       supabase login
       supabase link --project-ref SEU_PROJETO
       supabase secrets set OPENAI_API_KEY=sua_chave
       supabase secrets set ALLOWED_ORIGIN=https://carlospatrickds.github.io
       supabase functions deploy analyze-meal

Opcional: `OPENAI_MODEL`. O padrão é `gpt-6-luna`, porque a OpenAI desliga o `gpt-4.1-mini` em 14/01/2027.

A chave da OpenAI fica só no servidor. Defina também um limite de gasto no painel da OpenAI.

## 2. Frontend

1. Preencha `public/config.js` com a URL e a chave **publishable** (`sb_publishable_...`), nunca a secret/service_role.
2. Em Settings > Pages do repositório, escolha Source: GitHub Actions. Cada push na `main` publica a pasta `public` em https://carlospatrickds.github.io/calckal/
3. Para instalar: no iPhone, Compartilhar > Adicionar à Tela de Início; no Android, menu > Instalar app.

## Travas da meta

- Menor de 18 anos: sem meta.
- Gravidez, lactação, transtorno alimentar, doença ou remédio que afete o peso: sem meta. O app guarda só uma marca, sem perguntar qual é o caso.
- IMC abaixo de 20: manutenção, nunca déficit. Abaixo de 18,5, também um alerta.
- Déficit de no máximo 20% do gasto e cerca de 500 kcal.
- Meta nunca abaixo da TMB nem de 1.200 kcal (mulheres) ou 1.500 kcal (homens).

São escolhas conservadoras de projeto. Peça a revisão de um nutricionista antes de abrir ao público.

## Limite de uso

São 20 análises de foto por usuário por dia, contadas no banco. Para mudar, altere `v_limit` em `consume_analysis`.

## Antes de abrir ao público

- Política de privacidade (LGPD): peso e alimentação são dados de saúde, e a foto passa pela OpenAI.
- Exclusão da conta: "Apagar meus dados" remove perfil, pesagens e refeições, mas o login e o contador de análises continuam.
- SMTP próprio no Supabase: o envio de e-mail embutido tem limite baixo.
- Base TACO/TBCA para recalcular calorias a partir de alimento e gramas, deixando a IA só com a identificação.
