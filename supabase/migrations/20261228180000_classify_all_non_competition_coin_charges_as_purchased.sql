alter table public.mc_coin_ledger drop column coin_bucket;
alter table public.mc_coin_ledger add column coin_bucket text generated always as (
 case when event_type in (
  'lesson_reward','streak_reward','correct_answer_reward','points_conversion','invite_reward',
  'competition_entry','competition_reentry','assignment_teacher_payout','bonus_expiry','admin_adjustment','reversal'
 ) then 'earned' else 'purchased' end
) stored;
update public.mc_coin_wallets w set
 purchased_balance=least(w.balance,greatest(0,coalesce((select sum(l.coin_delta) from public.mc_coin_ledger l where l.user_id=w.user_id and l.coin_bucket='purchased'),0))),
 earned_balance=w.balance-least(w.balance,greatest(0,coalesce((select sum(l.coin_delta) from public.mc_coin_ledger l where l.user_id=w.user_id and l.coin_bucket='purchased'),0)));
