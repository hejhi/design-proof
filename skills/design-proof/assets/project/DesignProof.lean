namespace DesignProof

/-- A design as a state machine over states `S` and events `E`: a start state and a step function that
returns `none` for an event that cannot occur in a state. -/
structure Machine (S E : Type) where
  init : S
  step : S → E → Option S

/-- The states a run of `events` passes through, starting with the start state, or `none` if an event
cannot occur in the state it reaches. -/
def Machine.run (m : Machine S E) (events : List E) : Option (List S) :=
  events.foldl (fun run e => run.bind fun states =>
    (m.step (states.getLast?.getD m.init) e).map (states ++ [·])) (some [m.init])

/-- A run that ends with event `e` is a run of the earlier events followed by one step. -/
theorem Machine.run_concat (m : Machine S E) (events : List E) (e : E) :
    m.run (events ++ [e]) = (m.run events).bind fun states =>
      (m.step (states.getLast?.getD m.init) e).map (states ++ [·]) := by
  simp [Machine.run, List.foldl_append]

/-- The states that some run of `m` ends in. -/
inductive Machine.Reachable (m : Machine S E) : S → Prop
  | init : m.Reachable m.init
  | step {s : S} {e : E} {s' : S} : m.Reachable s → m.step s e = some s' → m.Reachable s'

/-- Every run ends in a reachable state. -/
theorem Machine.run_reachable {m : Machine S E} {events : List E} {states : List S}
    (h : m.run events = some states) : ∃ s, states.getLast? = some s ∧ m.Reachable s := by
  obtain rfl | ⟨events, e, rfl⟩ := List.eq_nil_or_concat events
  · cases h; exact ⟨m.init, rfl, .init⟩
  rw [List.concat_eq_append, Machine.run_concat] at h
  obtain ⟨prior, hprior, hstep⟩ := Option.bind_eq_some_iff.mp h
  obtain ⟨s', hs', rfl⟩ := Option.map_eq_some_iff.mp hstep
  obtain ⟨s, hlast, hs⟩ := Machine.run_reachable hprior
  rw [hlast] at hs'
  exact ⟨s', by simp, .step hs hs'⟩
termination_by events.length

/-- Every reachable state ends some run. -/
theorem Machine.Reachable.run {m : Machine S E} {s : S} (h : m.Reachable s) :
    ∃ events states, m.run events = some states ∧ states.getLast? = some s := by
  induction h with
  | init => exact ⟨[], [m.init], rfl, rfl⟩
  | @step s e s' _ hstep ih =>
    obtain ⟨events, states, hrun, hlast⟩ := ih
    exact ⟨events ++ [e], states ++ [s'], by rw [Machine.run_concat, hrun]; simp [hlast, hstep], by simp⟩

/-- A claim over runs: whenever a run satisfies `applies`, it satisfies `holds`. -/
structure Claim (S E : Type) where
  applies : List E → List S → Prop
  holds : List E → List S → Prop

/-- `m` satisfies the claim on every run it can make. -/
def Claim.Sat (c : Claim S E) (m : Machine S E) : Prop :=
  ∀ events states, m.run events = some states → c.applies events states → c.holds events states

/-- The last step of a run: the state before its last event, the event, and the state after it. -/
def lastStep (events : List E) (states : List S) : Option (S × E × S) :=
  match events.getLast?, states.reverse with
  | some e, s' :: s :: _ => some (s, e, s')
  | _, _ => none

theorem lastStep_concat (events : List E) (e : E) (states : List S) (s' : S) :
    lastStep (events ++ [e]) (states ++ [s']) = states.getLast?.map (·, e, s') := by
  rw [← List.head?_reverse]
  simp only [lastStep, List.getLast?_concat, List.reverse_append, List.reverse_cons, List.reverse_nil,
    List.nil_append, List.singleton_append]
  cases states.reverse <;> rfl

/-- A claim about the last step of a run, for a scenario with one trigger: WHEN event `e` occurs in
state `s` and `trigger s e` holds, the step to `s'` satisfies `response s e s'`. -/
def Claim.onStep (trigger : S → E → Prop) (response : S → E → S → Prop) : Claim S E where
  applies events states := ∃ s e s', lastStep events states = some (s, e, s') ∧ trigger s e
  holds events states := ∃ s e s', lastStep events states = some (s, e, s') ∧ response s e s'

/-- A claim about the last state of a run, for an invariant: every state that satisfies `condition`
satisfies `property`. -/
def Claim.always (condition property : S → Prop) : Claim S E where
  applies _ states := ∃ s, states.getLast? = some s ∧ condition s
  holds _ states := ∃ s, states.getLast? = some s ∧ property s

theorem Claim.onStep_sat_iff {m : Machine S E} {trigger : S → E → Prop} {response : S → E → S → Prop} :
    (Claim.onStep trigger response).Sat m ↔
      ∀ s e s', m.Reachable s → m.step s e = some s' → trigger s e → response s e s' := by
  constructor
  · intro hsat s e s' hs hstep htrigger
    obtain ⟨events, states, hrun, hlast⟩ := hs.run
    have hrun' : m.run (events ++ [e]) = some (states ++ [s']) := by
      rw [Machine.run_concat, hrun]; simp [hlast, hstep]
    obtain ⟨_, _, _, hls, hresponse⟩ :=
      hsat _ _ hrun' ⟨s, e, s', by rw [lastStep_concat, hlast]; rfl, htrigger⟩
    rw [lastStep_concat, hlast] at hls
    cases hls
    exact hresponse
  · intro h events states hrun ⟨s, e, s', hls, htrigger⟩
    obtain rfl | ⟨events, e₀, rfl⟩ := List.eq_nil_or_concat events
    · simp [lastStep] at hls
    rw [List.concat_eq_append, Machine.run_concat] at hrun
    obtain ⟨prior, hprior, hstep⟩ := Option.bind_eq_some_iff.mp hrun
    obtain ⟨x, hx, rfl⟩ := Option.map_eq_some_iff.mp hstep
    obtain ⟨p, hlast, hp⟩ := Machine.run_reachable hprior
    rw [List.concat_eq_append, lastStep_concat, hlast] at hls
    cases hls
    rw [hlast] at hx
    exact ⟨s, e, s', by rw [List.concat_eq_append, lastStep_concat, hlast]; rfl, h s e s' hp hx htrigger⟩

theorem Claim.always_sat_iff {m : Machine S E} {condition property : S → Prop} :
    (Claim.always condition property : Claim S E).Sat m ↔
      ∀ s, m.Reachable s → condition s → property s := by
  constructor
  · intro hsat s hs hcondition
    obtain ⟨events, states, hrun, hlast⟩ := hs.run
    obtain ⟨_, hlast', hproperty⟩ := hsat events states hrun ⟨s, hlast, hcondition⟩
    rw [hlast] at hlast'
    cases hlast'
    exact hproperty
  · intro h events states hrun ⟨s, hlast, hcondition⟩
    obtain ⟨p, hlast', hp⟩ := Machine.run_reachable hrun
    rw [hlast] at hlast'
    cases hlast'
    exact ⟨s, hlast, h s hp hcondition⟩

/-- A claim that holds for `design`, applies to at least one run of `design`, and fails for some
machine. -/
structure Evidence (c : Claim S E) (design : Machine S E) : Prop where
  proof : c.Sat design
  witness : ∃ events states, design.run events = some states ∧ c.applies events states
  mutant : ∃ m : Machine S E, ¬ c.Sat m

end DesignProof
