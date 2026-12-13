create table users (
  id text primary key,
  email text,
  display_name text,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  stripe_customer_id text,
  stripe_subscription_id text,
  agent_period_start date not null default current_date,
  agent_runs_used integer not null default 0,
  created_at timestamptz not null default now()
);

create table categories (
  id text primary key,
  user_id text not null references users (id),
  name text not null,
  kind text not null check (kind in ('income', 'expense')),
  unique (user_id, name)
);

create table transactions (
  id text primary key,
  user_id text not null references users (id),
  posted_on date not null,
  description text not null,
  amount_cents integer not null,
  category_id text references categories (id),
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

create index transactions_user_posted_idx on transactions (user_id, posted_on desc);

create table invoices (
  id text primary key,
  user_id text not null references users (id),
  number text not null,
  customer_name text not null,
  issued_on date not null,
  due_on date not null,
  amount_cents integer not null,
  status text not null check (status in ('draft', 'open', 'paid', 'void')),
  paid_on date,
  created_at timestamptz not null default now()
);

create index invoices_user_due_idx on invoices (user_id, due_on);

create table reconciliation_matches (
  id text primary key,
  user_id text not null references users (id),
  transaction_id text not null references transactions (id),
  invoice_id text not null references invoices (id),
  status text not null check (status in ('proposed', 'confirmed', 'rejected')),
  confidence numeric not null,
  created_at timestamptz not null default now()
);

create index reconciliation_user_idx on reconciliation_matches (user_id, status);

create table agent_runs (
  id text primary key,
  user_id text not null references users (id),
  question text not null,
  mode text not null,
  status text not null,
  answer_json jsonb not null,
  created_at timestamptz not null default now()
);

create index agent_runs_user_idx on agent_runs (user_id, created_at desc);

create table agent_traces (
  id text primary key,
  run_id text not null references agent_runs (id),
  step integer not null,
  kind text not null,
  name text,
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index agent_traces_run_idx on agent_traces (run_id, step);

create table proposed_actions (
  id text primary key,
  user_id text not null references users (id),
  run_id text references agent_runs (id),
  tool text not null,
  args jsonb not null,
  summary text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  result jsonb,
  created_at timestamptz not null default now()
);

create index proposed_actions_user_idx on proposed_actions (user_id, created_at desc);

create table stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

create table app_settings (
  key text primary key,
  value text not null
);
