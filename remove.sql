-- إزالة عامل: يفقد الدخول للحانوت فورا
create or replace function remove_member(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := my_shop_any();
begin
  if v_shop is null or not is_owner() then raise exception 'غير المالك يقدر'; end if;
  if p_user = auth.uid() then raise exception 'ما تقدرش تزيل روحك'; end if;
  delete from members where user_id = p_user and shop_id = v_shop and role = 'staff';
  if not found then raise exception 'العامل ما كانش'; end if;
end $$;

-- إلغاء كود دعوة ما استعملش
create or replace function revoke_invite(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v_shop uuid := my_shop_any();
begin
  if v_shop is null or not is_owner() then raise exception 'غير المالك يقدر'; end if;
  delete from invites where code = upper(trim(p_code)) and shop_id = v_shop and not used;
end $$;

revoke all on function remove_member(uuid), revoke_invite(text) from public, anon;
grant execute on function remove_member(uuid), revoke_invite(text) to authenticated;
