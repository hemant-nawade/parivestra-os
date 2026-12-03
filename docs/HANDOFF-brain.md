# Brain + Feedback Loop — handoff

**Owner:** Arya · **Module:** `apps/brain` · **Migration:** `supabase/migrations/0002_brain_feedback.sql`

Feedback loop tabhi chalega jab har module **kaam shuru karte waqt** bata de ki kya expect kar raha hai,
aur **kaam khatam hone pe** bata de ki actually kya hua. Isliye ye handoff sabse pehle padhna hai —
baad mein ye fields add nahi ho payengi.

---

## Hemant ko (core DB)

1. `0002_brain_feedback.sql` ko `0001_core.sql` ke baad run karna hai.
2. Supabase pe **pgvector extension** enable karni padegi (`create extension vector;`) —
   Dashboard → Database → Extensions.
3. Core migration mein `actors` table honi chahiye with `id`, `kind ('person'|'agent')`, `display_name`.
   Mere file mein uska `IF NOT EXISTS` stub hai — aapka version chalega, stub skip ho jaayega.
4. JWT mein `role_name` claim chahiye (`member` / `lead` / `finance` / `admin`).
   RLS isi pe depend karta hai. Agar aap dusra naam use kar rahe ho to bata dena,
   `current_role_name()` ek hi jagah badal jaayega.
5. `track` field (`core` / `games` / `media`) maine `brain_docs` aur `entity_cards` dono pe rakha hai,
   aapke deal-level track se match karne ke liye.

**Core mein kuch add nahi karna padega.** Expected/actual alag tables mein hai, inline columns nahi —
isse kisi ka schema nahi tootega.

---

## Sabko — do calls, bas

### 1. Kaam shuru karte waqt

```ts
await supabase.rpc('record_expectation', {
  p_subject_type:   'proposal',          // task | agent_run | proposal | lead | campaign |
                                         // revenue_entry | vendor_payment | eod_report
  p_subject_id:     proposal.id,
  p_actor_id:       currentActorId,      // person ya agent, dono actors table se
  p_metric:         'win_probability',
  p_metric_kind:    'ratio',             // numeric | ratio | boolean | categorical
  p_expected_value: 0.6,
  p_confidence:     0.7,
  p_basis:          'pichle 3 fashion CPS deals'
});
```

### 2. Result pata chalne pe

```ts
await supabase.rpc('record_outcome', {
  p_subject_type: 'proposal',
  p_subject_id:   proposal.id,
  p_metric:       'win_probability',
  p_actual_value: 0,                     // haar gaya
  p_proof_url:    proofLink,             // BR-11
  p_recorded_by:  currentActorId         // agent/service-role calls mein ZAROORI
});
```

Score apne aap ban jaata hai. Aapko kuch calculate nahi karna.

### 3. Agar aapka agent chal raha hai — run se pehle notes utha lo

```ts
const { data: notes } = await supabase.rpc('get_context_notes', {
  p_actor_id:     agentId,
  p_scope:        'proposal_pricing',
  p_subject_type: 'proposal',
  p_subject_id:   proposal.id
});
// in notes ko prompt ke context mein daal do — yahi loop band karta hai
```

---

## Kis module ko kya register karna hai

| Kaun | Subject | Metric | Kind | Expected kab | Actual kab |
|---|---|---|---|---|---|
| **Sneha** (Pulse) | `revenue_entry` | `amount` | numeric | entry banate waqt (reported) | confirm hone pe |
| **Sneha** (Pulse) | `task` | `impact_score` | numeric | member jab suggest kare | lead jab confirm kare |
| **Sneha** (Pulse) | `task` | `closed_on_time` | boolean | task banate waqt (1) | close ya deadline pe |
| **Shravani** (EOD) | `eod_report` | `fields_extracted` | ratio | SLM ka confidence | human correction ke baad |
| **Ramsha** (Agents) | `agent_run` | `task_success` | boolean | run start pe (1) | run khatam pe |
| **Ramsha** (Agents) | `agent_run` | `runtime_seconds` | numeric | estimate | actual |
| **Nihal** (Scouting) | `lead` | `lead_score` | numeric | agent score dete waqt | human review ke baad |
| **Nihal** (Scouting) | `lead` | `stage` | categorical | predicted stage | 14 din baad actual stage |
| **Anuradha** (DSP) | `campaign` | `roas` | numeric | campaign plan karte waqt | week ke end pe |
| **Hemant** (PATE) | `vendor_payment` | `days_to_clear` | numeric | invoice banate waqt | clear hone pe |

Agar aapko koi aur metric chahiye, bol dena — enum mein add kar doonga.

---

## Scoring kaise hoti hai

| Kind | Formula | Example |
|---|---|---|
| `numeric` | `1 − |actual−expected| / max(|expected|, |actual|, 1)` | 50,000 expected, 40,000 actual → **0.80** |
| `ratio` | `1 − |actual−expected|` | 0.6 expected, 0 actual → **0.40** |
| `boolean` | match → 1, warna 0 | 1 vs 1 → **1.00** |
| `categorical` | label match → 1, warna 0 | `qualified` vs `needs_review` → **0.00** |

Saath mein `signed_error` aur `direction` (`over` / `under` / `exact`) bhi store hota hai —
isi se pata chalta hai ki koi banda ya agent hamesha zyada bolta hai ya kam.

---

## Do rules jo code mein enforce hain

1. **Evidence ke bina insight nahi.** `insights` pe deferred constraint trigger hai — agar usi
   transaction mein `insight_evidence` ki ek bhi row nahi, to commit fail ho jaayega.
   Isliye insight aur uska evidence **ek hi transaction** mein daalna.
2. **Expectation ke bina outcome nahi.** `record_outcome` error dega agar pehle expectation
   register nahi hui. Ye jaan-boojh ke hai — warna log sirf achhe results report karenge.

---

## Mera status

| Cheez | Haalat |
|---|---|
| Schema + scoring + views + RLS | Ho gaya, Postgres 16 pe test kiya |
| `record_expectation` / `record_outcome` / `get_context_notes` | Ho gaya, test kiya |
| Brain UI (`apps/brain`) | Ho gaya |
| Improvement notes auto-generate | Abhi manual; next sprint |
| Ask the Brain (embeddings + search) | Tables ready, search v2 mein |

**Mujhe aap sabse chahiye:** jaise hi aapka module pehla record banaye, mujhe ek `subject_id`
bhej do — main dashboard pe verify kar lunga ki loop band ho raha hai.
