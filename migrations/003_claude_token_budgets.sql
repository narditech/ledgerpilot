create table claude_token_budgets (
  user_id text primary key,
  day date not null,
  tokens integer not null
);
