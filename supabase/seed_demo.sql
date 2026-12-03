-- ============================================================================
-- Parivestra OS — DEMO DATA (optional)
-- Run once after the 3 migrations, so the V1 demo shows real-looking numbers.
-- Names come from the demand/supply sheet in the PRD; amounts are illustrative.
-- Skips itself if it has already been run.
-- To remove later:  run supabase/seed_demo_cleanup.sql
-- ============================================================================

do $$
declare
  -- parties
  p_myntra uuid; p_meesho uuid; p_swiggy uuid; p_gostops uuid; p_tira uuid; p_licious uuid;
  p_hyzzo uuid; p_woosh uuid; p_pantech uuid; p_adsv uuid; p_affle uuid; p_mcwin uuid;
  -- people (offline demo actors, no login)
  a_aryan uuid; a_akansha uuid; a_aastha uuid; a_shubham uuid;
  -- agents
  g_gap uuid; g_scout uuid; g_prop uuid; g_eod uuid;
  -- misc
  d_ids uuid[];
  v_exp uuid;
  i int;
  v_subject uuid;
  v_actor uuid;
  v_expected numeric;
  v_actual numeric;
  v_days int;
  v_ins uuid;
  v_note uuid;
  e_myntra uuid; e_hyzzo uuid; e_woosh uuid; e_swiggy uuid;
  v_doc uuid;
begin
  if exists (select 1 from parties where name = 'Myntra') then
    raise notice 'demo data already present — skipping';
    return;
  end if;

  -- ---------------------------------------------------------------- parties
  insert into parties (name, tags, aliases, industry) values ('Myntra',  '{brand,marketplace}', '{}', 'Fashion e-commerce') returning id into p_myntra;
  insert into parties (name, tags, aliases, industry) values ('Meesho',  '{brand,marketplace}', '{}', 'Social commerce') returning id into p_meesho;
  insert into parties (name, tags, aliases, industry) values ('Swiggy',  '{brand}', '{}', 'Food delivery') returning id into p_swiggy;
  insert into parties (name, tags, aliases, industry) values ('GoStops', '{brand}', '{}', 'Travel / hostels') returning id into p_gostops;
  insert into parties (name, tags, aliases, industry) values ('Tira',    '{brand}', '{}', 'Beauty e-commerce') returning id into p_tira;
  insert into parties (name, tags, aliases, industry) values ('Licious', '{brand}', '{}', 'Meat & seafood D2C') returning id into p_licious;
  insert into parties (name, tags, aliases, industry) values ('Hyzzo',   '{coupon}', '{}', 'Coupons & cashback') returning id into p_hyzzo;
  insert into parties (name, tags, aliases, industry) values ('Woosh',   '{coupon}', '{}', 'Coupons & cashback') returning id into p_woosh;
  insert into parties (name, tags, aliases, industry) values ('Pantech', '{agency}', '{}', 'Performance agency') returning id into p_pantech;
  insert into parties (name, tags, aliases, industry) values ('Adsvmedia','{affiliate_network}', '{}', 'Affiliate network') returning id into p_adsv;
  insert into parties (name, tags, aliases, industry) values ('Affle',   '{affiliate_network}', '{}', 'Mobile ad network') returning id into p_affle;
  insert into parties (name, tags, aliases, industry) values ('McWin',   '{affiliate_network}', '{}', 'Affiliate network') returning id into p_mcwin;

  -- ---------------------------------------------------------------- people
  insert into actors (kind, display_name) values ('person', 'Aryan')   returning id into a_aryan;
  insert into actors (kind, display_name) values ('person', 'Akansha') returning id into a_akansha;
  insert into actors (kind, display_name) values ('person', 'Aastha')  returning id into a_aastha;
  insert into actors (kind, display_name) values ('person', 'Shubham') returning id into a_shubham;

  -- ---------------------------------------------------------------- agents
  g_gap   := create_agent('Gap agent',       'AG-GAP-01',   'Daily gap report: pairs behind daily target', 'L0',
                          '{"metric":"pairs_on_target","scopes":["deals","revenue:read"]}');
  g_scout := create_agent('Scouting agent',  'AG-SCOUT-01', 'Finds and scores omnichannel leads', 'L1',
                          '{"metric":"lead_score_accuracy","channels":["linkedin","instagram","email","web"]}');
  g_prop  := create_agent('Proposal agent',  'AG-PROP-01',  'Drafts proposals from the Brain (needs approval)', 'L2',
                          '{"metric":"win_probability","requires_approval":true}');
  g_eod   := create_agent('EOD standardiser','AG-EOD-01',   'Turns free-text EOD into task, metric, value, source, blocker', 'L1',
                          '{"metric":"fields_extracted","model":"unsloth/gemma-4-E2B-it-GGUF"}');

  -- ---------------------------------------------------------------- deals
  insert into deals (brand_id, partner_id, via_id, campaign_type, payout_model, owner_actor_id, status, track, client_code) values
    (p_myntra,  p_hyzzo,   null,   'coupons', 'CPS', a_aryan,   'live',     'core',  'CL-0001'),
    (p_myntra,  p_woosh,   null,   'coupons', 'CPS', a_aryan,   'live',     'core',  'CL-0001'),
    (p_swiggy,  p_hyzzo,   null,   'coupons', 'CPA', a_akansha, 'live',     'core',  'CL-0002'),
    (p_gostops, p_woosh,   null,   'coupons', 'CPS', a_akansha, 'live',     'core',  'CL-0003'),
    (p_tira,    p_mcwin,   p_adsv, 'cps',     'CPS', a_aastha,  'live',     'core',  'CL-0004'),
    (p_meesho,  p_affle,   null,   'cps',     'CPS', a_aastha,  'live',     'media', 'CL-0005'),
    (p_licious, p_pantech, null,   'cpl',     'CPL', a_shubham, 'paused',   'core',  null),
    (p_meesho,  p_pantech, null,   'cpm',     'fixed', a_shubham, 'prospect', 'games', null);
  select array_agg(id order by created_at) into d_ids from deals;

  -- ---------------------------------------------------------------- tasks + runs
  insert into tasks (title, module, status, priority, assignee_actor_id, created_by_actor_id, deal_id, target_metric, baseline, expected, due_on) values
    ('Myntra × Hyzzo is 18% below daily target — push weekend coupon', 'pulse', 'open', 1, a_aryan, g_gap, d_ids[1], 'daily_revenue', 9800, 12000, current_date + 2),
    ('Collect payout report proof for GoStops × Woosh (Nov)', 'pulse', 'in_progress', 2, a_akansha, a_akansha, d_ids[4], 'revenue_confirmed', 0, 145000, current_date + 1),
    ('Find 3 new coupon partners for Licious', 'scouting', 'open', 2, g_scout, a_shubham, d_ids[7], 'qualified_leads', 0, 3, current_date + 5),
    ('Draft renewal proposal for Tira via Adsvmedia', 'brain', 'blocked', 2, g_prop, a_aastha, d_ids[5], 'win_probability', null, 0.6, current_date + 3),
    ('Standardise yesterday''s EOD reports', 'eod', 'done', 3, g_eod, g_eod, null, 'fields_extracted', null, 0.9, current_date - 1);

  insert into agent_runs (agent_id, status, summary, cost_inr, started_at, finished_at) values
    (g_gap,   'succeeded', '3 pairs below 80% of daily target flagged', 0, now() - interval '5 hours', now() - interval '5 hours' + interval '40 seconds'),
    (g_scout, 'succeeded', '12 leads captured, 4 scored above 70', 0, now() - interval '3 hours', now() - interval '3 hours' + interval '3 minutes'),
    (g_prop,  'failed',    'Missing rate card for Tira — waiting on owner', 0, now() - interval '2 hours', now() - interval '2 hours' + interval '15 seconds'),
    (g_eod,   'succeeded', '6 EOD reports standardised, 1 sent back for missing value', 0, now() - interval '20 hours', now() - interval '20 hours' + interval '1 minute');

  -- ---------------------------------------------------------------- feedback loop history
  -- 48 scored runs over 60 days, people and agents, with a visible bias pattern:
  --   Aryan over-estimates revenue, Scouting agent under-scores leads,
  --   EOD standardiser improves over time.
  for i in 1..48 loop
    v_subject := gen_random_uuid();
    v_days := 48 - i;   -- oldest first, newest today
    case i % 4
      when 0 then  -- Aryan, revenue_entry amount (over-estimates)
        v_actor := a_aryan; v_expected := 50000 + (i * 700);
        v_actual := round(v_expected * (0.72 + (i % 5) * 0.03));
        v_exp := record_expectation('revenue_entry', v_subject, v_actor, 'amount', 'numeric', v_expected, null, 0.7, 'owner estimate');
        perform record_outcome('revenue_entry', v_subject, 'amount', v_actual, null, 'https://example.com/proof/' || i, v_actor);
      when 1 then  -- Akansha, revenue_entry amount (accurate)
        v_actor := a_akansha; v_expected := 40000 + (i * 500);
        v_actual := round(v_expected * (0.95 + (i % 3) * 0.03));
        v_exp := record_expectation('revenue_entry', v_subject, v_actor, 'amount', 'numeric', v_expected, null, 0.8, 'network dashboard');
        perform record_outcome('revenue_entry', v_subject, 'amount', v_actual, null, 'https://example.com/proof/' || i, v_actor);
      when 2 then  -- Scouting agent, lead_score (under-scores)
        v_actor := g_scout; v_expected := 55 + (i % 7);
        v_actual := v_expected + 14 + (i % 4);
        v_exp := record_expectation('lead', v_subject, v_actor, 'lead_score', 'numeric', v_expected, null, 0.6, 'channel signals');
        perform record_outcome('lead', v_subject, 'lead_score', v_actual, null, null, a_shubham);
      else         -- EOD standardiser, fields_extracted ratio (improving)
        v_actor := g_eod; v_expected := 0.9;
        v_actual := least(1, 0.45 + i * 0.011);
        v_exp := record_expectation('eod_report', v_subject, v_actor, 'fields_extracted', 'ratio', v_expected, null, 0.9, 'SLM confidence');
        perform record_outcome('eod_report', v_subject, 'fields_extracted', v_actual, null, null, a_aastha);
    end case;
    update expectations set created_at = now() - (v_days || ' days')::interval - interval '6 hours' where id = v_exp;
    update outcomes     set recorded_at = now() - (v_days || ' days')::interval where expectation_id = v_exp;
    update feedback_scores set scored_at = now() - (v_days || ' days')::interval where expectation_id = v_exp;
  end loop;

  -- a few expectations still waiting for their outcome
  perform record_expectation('task', gen_random_uuid(), a_aryan, 'closed_on_time', 'boolean', 1, null, 0.8, 'weekend coupon push');
  perform record_expectation('agent_run', gen_random_uuid(), g_prop, 'task_success', 'boolean', 1, null, 0.7, 'Tira renewal draft');
  perform record_expectation('lead', gen_random_uuid(), g_scout, 'stage', 'categorical', null, 'qualified', 0.6, 'Licious coupon partner');

  -- ---------------------------------------------------------------- Brain memory + cards
  insert into brain_docs (title, module, source_kind, source_ref, body, track, occurred_at)
  values ('Myntra × Hyzzo November payout report', 'pulse', 'sheet', 'demo-sheet-row-14',
          'Confirmed ₹3,10,000 net for November. Weekend coupon pushes delivered ~40% of volume.', 'core', now() - interval '2 days')
  returning id into v_doc;

  insert into entity_cards (kind, name, industry, track, owner_id, summary, refreshed_at) values
    ('brand',   'Myntra', 'Fashion e-commerce', 'core', a_aryan,  'Largest coupon-led brand. Two live partners; weekend pushes drive volume.', now())
    returning id into e_myntra;
  insert into entity_cards (kind, name, industry, track, owner_id, summary, refreshed_at) values
    ('partner', 'Hyzzo', 'Coupons & cashback', 'core', a_akansha, 'Coupon partner across Myntra, Swiggy, Shopsy. Reliable payouts, slow proof.', now())
    returning id into e_hyzzo;
  insert into entity_cards (kind, name, industry, track, owner_id, summary, refreshed_at) values
    ('partner', 'Woosh', 'Coupons & cashback', 'core', a_akansha, 'Coupon partner, strong on travel (GoStops) and fashion.', now())
    returning id into e_woosh;
  insert into entity_cards (kind, name, industry, track, owner_id, summary, refreshed_at) values
    ('brand',   'Swiggy', 'Food delivery', 'core', a_akansha, 'CPA deal via Hyzzo. Steady, low margin.', now())
    returning id into e_swiggy;

  insert into entity_facts (entity_id, label, value, doc_id, source_note) values
    (e_myntra, 'payout model', 'CPS', null, 'deal record'),
    (e_myntra, 'November net (Hyzzo)', '₹ 3,10,000', v_doc, null),
    (e_myntra, 'best day', 'Saturday', v_doc, null),
    (e_hyzzo,  'proof turnaround', '~6 days', null, 'finance desk, Nov'),
    (e_hyzzo,  'brands served', 'Myntra, Swiggy, Shopsy', null, 'demand & supply sheet'),
    (e_woosh,  'brands served', 'Myntra, GoStops, Swiggy', null, 'demand & supply sheet'),
    (e_swiggy, 'payout model', 'CPA', null, 'deal record');

  -- ---------------------------------------------------------------- insights (each with evidence, same tx)
  insert into insights (headline, detail, category, module, entity_id, rupee_value, confidence, found_by, found_on)
  values ('Myntra × Hyzzo running 18% below daily target',
          'DRR ₹9,800 vs daily target ₹12,000 for 6 working days.', 'gap', 'pulse', e_myntra, -2200, 0.85, g_gap, current_date)
  returning id into v_ins;
  insert into insight_evidence (insight_id, doc_id, ref_label) values (v_ins, v_doc, 'Nov payout report'), (v_ins, null, 'DRR history, last 6 days');

  insert into insights (headline, detail, category, module, entity_id, rupee_value, confidence, found_by, found_on)
  values ('Woosh can be added to Swiggy (already converts for GoStops)',
          'Same coupon audience; similar partners delivered ~120 orders/day within 30 days.', 'opportunity', 'scouting', e_swiggy, 4500, 0.6, g_scout, current_date)
  returning id into v_ins;
  insert into insight_evidence (insight_id, ref_label) values (v_ins, 'GoStops × Woosh DRR, Oct–Nov'), (v_ins, 'Swiggy × Hyzzo order mix');

  insert into insights (headline, detail, category, module, entity_id, rupee_value, confidence, found_by, found_on)
  values ('Hyzzo proofs arrive ~6 days late',
          'Revenue stays "reported" instead of "confirmed" for most of the week.', 'risk', 'pulse', e_hyzzo, -1500, 0.7, g_gap, current_date - 1)
  returning id into v_ins;
  insert into insight_evidence (insight_id, ref_label) values (v_ins, 'Finance desk proof log, Nov');

  insert into insights (headline, detail, category, module, rupee_value, confidence, found_by, found_on, acted_on)
  values ('Weekend coupon pushes lift fashion DRR ~40%',
          'Pattern across Myntra pairs for 4 straight weeks.', 'pattern', 'brain', 3000, 0.75, g_gap, current_date - 2, true)
  returning id into v_ins;
  insert into insight_evidence (insight_id, doc_id, ref_label) values (v_ins, v_doc, 'Nov payout report');

  -- ---------------------------------------------------------------- improvement notes (approved by a lead)
  insert into improvement_notes (actor_id, actor_kind, scope, note, evidence_n, avg_accuracy, status)
  values (a_aryan, 'person', 'amount',
          'Aryan''s revenue estimates run ~20% high. Start from last week''s confirmed DRR, not the target.', 12, 0.79, 'active')
  returning id into v_note;
  insert into improvement_applications (note_id, subject_type, subject_id) values
    (v_note, 'revenue_entry', gen_random_uuid()), (v_note, 'revenue_entry', gen_random_uuid());

  insert into improvement_notes (actor_id, actor_kind, scope, note, evidence_n, avg_accuracy, status)
  values (g_scout, 'agent', 'lead_score',
          'Scouting agent under-scores leads that already work with a competitor. Add +10 when a competitor link exists.', 12, 0.78, 'active')
  returning id into v_note;
  insert into improvement_applications (note_id, subject_type, subject_id) values (v_note, 'lead', gen_random_uuid());

  insert into improvement_notes (actor_kind, scope, note, evidence_n, avg_accuracy, status)
  values ('agent', 'fields_extracted',
          'If an EOD line has no number, ask the person for the value instead of guessing.', 12, 0.83, 'active');

  insert into events (type, source_module, payload) values
    ('deal.turned_red', 'pulse', jsonb_build_object('deal_id', d_ids[1])),
    ('lead.qualified', 'scouting', '{"count": 4}');

  -- ---------------------------------------------------------------- Pulse revenue: targets + confirmed revenue
  declare
    v_ms date := date_trunc('month', current_date)::date;
    v_wdm int := working_days(date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date);
    v_wdp int := greatest(working_days(date_trunc('month', current_date)::date, current_date), 1);
    v_pace numeric[] := array[1.12, 0.92, 0.65, 1.05, 0.55, 0.88];
    v_target numeric[] := array[360000, 240000, 180000, 300000, 150000, 120000];
    v_reporter uuid[] := array[a_aryan, a_aryan, a_akansha, a_akansha, a_aastha, a_aastha];
    v_amt numeric;
  begin
    for i in 1..6 loop
      insert into monthly_targets (deal_id, month, amount, set_by) values (d_ids[i], v_ms, v_target[i], a_shubham);
      v_amt := round(v_target[i] / v_wdm * v_wdp * v_pace[i]);
      insert into revenue_entries (deal_id, entry_date, amount, status, proof_url, note, reported_by, confirmed_by, confirmed_at)
      values (d_ids[i], current_date, v_amt, 'confirmed', 'demo/proof-' || i || '.pdf', 'Network dashboard export (demo)',
              v_reporter[i], a_shubham, now());
    end loop;
    -- two reports waiting for finance to confirm
    insert into revenue_entries (deal_id, entry_date, amount, status, proof_url, note, reported_by) values
      (d_ids[3], current_date, 6500, 'reported', 'demo/proof-p1.pdf', 'Hyzzo dashboard, yesterday', a_akansha),
      (d_ids[5], current_date, 4200, 'reported', 'demo/proof-p2.pdf', 'McWin export', a_aastha);
  end;

  -- ---------------------------------------------------------------- DSP (separate flow)
  insert into parties (name, tags, industry) values
    ('Ajio', '{brand,marketplace}', 'Fashion e-commerce'),
    ('Nykaa', '{brand,marketplace}', 'Beauty e-commerce'),
    ('Zomato', '{brand}', 'Food delivery')
  on conflict (name) do nothing;

  insert into dsp_campaigns (name, brand_id, deal_id, platform, status, spend, conversions, revenue, expected_roas, period_start, created_by) values
    ('Myntra weekend coupons', p_myntra, d_ids[1], 'meta',   'active', 45000, 120, 171000, 3.5, current_date - 20, a_aryan),
    ('Tira festive CPS',       p_tira,   d_ids[5], 'google', 'active', 32500,  85,  94250, 3.0, current_date - 14, a_aastha),
    ('Meesho app installs',    p_meesho, d_ids[6], 'meta',   'paused', 18200,  64,  74620, 4.0, current_date - 30, a_aastha);

  insert into dsp_media_map (industry, channels, reason, status, source, created_by) values
    ('Fashion e-commerce', '{Instagram,Meta Ads,Coupon partners}', 'Visual discovery + coupon-led conversions already proven on Myntra.', 'approved', 'human', a_aryan),
    ('Beauty e-commerce',  '{Instagram,YouTube,Influencers}',      'Tutorial-led purchase; Tira CPS converts on creator traffic.',      'approved', 'human', a_aastha),
    ('Food delivery',      '{Coupon partners,Google Search}',       'High-intent, discount-driven orders (Swiggy via Hyzzo).',           'suggested', 'ai',    a_akansha);

  insert into dsp_opportunities (industry, party_id, opportunity_type, reason, priority, status, estimated_value, owner_actor_id, source, created_by)
  select 'Fashion e-commerce', id, 'Coupon campaign', 'Same audience as Myntra; Hyzzo and Woosh already deliver fashion orders.', 'high', 'new', 250000, a_aryan, 'gap', a_aryan
    from parties where name = 'Ajio';
  insert into dsp_opportunities (industry, party_id, opportunity_type, reason, priority, status, estimated_value, owner_actor_id, source, created_by)
  select 'Beauty e-commerce', id, 'Influencer + CPS', 'Tira CPS works; Nykaa buys the same creator traffic.', 'medium', 'review', 180000, a_aastha, 'gap', a_aastha
    from parties where name = 'Nykaa';

  -- ---------------------------------------------------------------- Workflow (agents + humans)
  declare
    v_wf uuid;
    v_run uuid;
  begin
    insert into workflows (name, description, module, created_by)
    values ('Lead qualification', 'Scouting agent finds and scores leads, a lead approves, the owner calls.', 'scouting', a_shubham)
    returning id into v_wf;
    insert into workflow_steps (workflow_id, position, title, actor_kind, actor_id, requires_approval, approver_role) values
      (v_wf, 1, 'Collect and score leads', 'agent', g_scout, true, 'lead'),
      (v_wf, 2, 'Call the brand and log outcome', 'person', a_shubham, false, null);
    insert into workflows (name, description, module, created_by)
    values ('End-of-day reporting', 'People write EOD, the standardiser structures it, the lead reviews.', 'eod', a_aastha);
    insert into workflow_steps (workflow_id, position, title, actor_kind, actor_id, requires_approval, approver_role)
    select id, 1, 'Write EOD in plain words', 'person', null, false, null from workflows where name = 'End-of-day reporting';
    insert into workflow_steps (workflow_id, position, title, actor_kind, actor_id, requires_approval, approver_role)
    select id, 2, 'Standardise into task / metric / value / source', 'agent', g_eod, true, 'lead' from workflows where name = 'End-of-day reporting';

    -- one live run waiting at the approval gate
    insert into workflow_runs (workflow_id, subject, started_by) values (v_wf, 'Licious coupon partners', a_shubham)
    returning id into v_run;
    perform wf_open_step(v_run, 1);
    update workflow_run_steps set status = 'waiting_approval', output = '5 coupon partners found, 3 scored above 70'
     where run_id = v_run and position = 1;
    update workflow_runs set status = 'waiting_approval' where id = v_run;
  end;

  -- ---------------------------------------------------------------- EOD history (demo people)
  insert into daily_reports (actor_id, report_date, body, status) values
    (a_aryan,   current_date - 1, 'Myntra x Hyzzo weekend push live. 9,800 from Hyzzo dashboard. Waiting on Woosh proof.', 'submitted'),
    (a_akansha, current_date - 1, 'GoStops x Woosh payout report collected, 1,45,000 from network export.', 'submitted');
  insert into task_logs (report_id, title, metric, value, source)
  select id, 'Myntra x Hyzzo weekend push', 'daily_revenue', 9800, 'Hyzzo dashboard' from daily_reports where actor_id = a_aryan;
  insert into task_logs (report_id, title, metric, value, source)
  select id, 'GoStops x Woosh payout report', 'revenue_reported', 145000, 'network export' from daily_reports where actor_id = a_akansha;
  insert into dependencies (actor_id, report_id, description, priority)
  select a_aryan, id, 'Woosh proof for Myntra pending', 2 from daily_reports where actor_id = a_aryan;

  raise notice 'demo data loaded';
end $$;
