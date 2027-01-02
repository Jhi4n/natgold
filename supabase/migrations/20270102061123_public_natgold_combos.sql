create schema if not exists natgold_public_catalog_private;
revoke all on schema natgold_public_catalog_private from public, anon, authenticated;
grant usage on schema natgold_public_catalog_private to anon, authenticated;

-- Intentionally public, read-only projection: no IDs, commissions, internal notes,
-- customer data or raw catalog JSON. The source table remains private.
create or replace function natgold_public_catalog_private.read_combos()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'slug',s.slug,'name',s.name,'tier',s.combo_tier,'price',s.price,
    'duration_minutes',s.duration_minutes,
    'benefits',coalesce((select jsonb_agg(x.value->>'label' order by x.ordinality)
      from jsonb_array_elements(coalesce(s.combo_definition->'included','[]'::jsonb)) with ordinality x(value,ordinality)
      where nullif(btrim(x.value->>'label'),'') is not null),'[]'::jsonb),
    'choices',coalesce((select jsonb_agg(jsonb_build_object(
      'label',case when g.value->>'key'='cut' then 'Tipo de corte'
        when jsonb_array_length(g.value->'options')=1 then g.value->'options'->0->>'label'
        else g.value->>'label' end,
      'options',case when jsonb_array_length(g.value->'options')=1 then '[]'::jsonb
        else coalesce((select jsonb_agg(o.value->>'label' order by o.ordinality)
          from jsonb_array_elements(g.value->'options') with ordinality o(value,ordinality)
          where nullif(btrim(o.value->>'label'),'') is not null),'[]'::jsonb) end
    ) order by g.ordinality) from jsonb_array_elements(coalesce(s.combo_definition->'groups','[]'::jsonb)) with ordinality g(value,ordinality)
      where jsonb_typeof(g.value->'options')='array'),'[]'::jsonb)
  ) order by s.combo_tier,s.slug),'[]'::jsonb)
  from public.mvp_services s
  where s.active and s.item_kind='service' and s.combo_tier in (1,2,3)
    and s.price_mode='fixed' and s.price>0 and s.combo_definition is not null;
$$;
revoke all on function natgold_public_catalog_private.read_combos() from public, anon, authenticated;
grant execute on function natgold_public_catalog_private.read_combos() to anon, authenticated;

create or replace function public.get_public_natgold_combos()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select natgold_public_catalog_private.read_combos();
$$;
revoke all on function public.get_public_natgold_combos() from public, anon, authenticated;
grant execute on function public.get_public_natgold_combos() to anon, authenticated;
notify pgrst,'reload schema';
