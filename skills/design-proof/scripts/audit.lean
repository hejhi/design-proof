import Lean
open Lean

/-! Audits the theorems that design evidence cites. It loads the compiled `Design` module as data, so
nothing defined in the audited files runs or changes how this program reads them.

Usage, from the design directory: `LEAN_PATH=.lake/build/lib/lean lean --run audit.lean <template> <module>:<line>...`, where
`<template>` is the skill's own `DesignProof.lean`.

For each `<module>:<line>` it prints one JSON line about the theorem whose name is on that line of that
module, with `"theorem": null` if there is none. A last line reports, as `"template"`, the first constant
that the template defines or depends on and that `Design` lacks or defines differently, or `null`, and as
`"kernel"`, the result of rechecking in the kernel every declaration of a module that does not come from
the Lean toolchain, on top of the toolchain's modules, which must include `Init`. -/

/-- `names` and every constant that their types and values use, transitively. -/
def closure (env : Environment) (names : Array Name) : Array Name := Id.run do
  let mut seen : NameSet := {}
  let mut todo := names
  while h : 0 < todo.size do
    let next := todo.back
    todo := todo.pop
    if seen.contains next then continue
    seen := seen.insert next
    if let some info := env.find? next then todo := todo ++ info.getUsedConstantsAsSet.toArray
  return seen.toArray.qsort (·.toString < ·.toString)

/-- The axioms that `name` depends on. -/
def axiomsOf (env : Environment) (name : Name) : Array Name :=
  (closure env #[name]).filter fun name => (env.find? name).any (·.isAxiom)

/-- The line that the name of `name`'s declaration starts on. -/
def nameLine? (env : Environment) (name : Name) : Option Nat :=
  (declRangeExt.find? (level := .server) env name <|> declRangeExt.find? (level := .exported) env name).map
    (·.selectionRange.pos.line)

/-- A constant that the cited theorem's statement names: its module and its doc comment. -/
def describe (env : Environment) (name : Name) : IO Json := do
  let module := (env.getModuleIdxFor? name).bind (env.header.moduleNames[·.toNat]?)
  let doc ← findSimpleDocString? env name
  return Json.mkObj [("name", toJson name.toString), ("module", toJson (module.map (·.toString))),
    ("doc", toJson doc)]

/-- The claim and the design that a statement is about, if it has one of the two cited forms:
`DesignProof.Evidence claim design` or `¬ DesignProof.Claim.Sat claim design`. -/
def parseStatement (type : Expr) : Option (String × Expr × Expr) :=
  let type := type.consumeMData
  if type.isAppOfArity `DesignProof.Evidence 4 then
    some ("Claim", type.getArg! 2, type.getArg! 3)
  else if type.isAppOfArity ``Not 1 && (type.getArg! 0).consumeMData.isAppOfArity `DesignProof.Claim.Sat 4 then
    let sat := (type.getArg! 0).consumeMData
    some ("Refutes", sat.getArg! 2, sat.getArg! 3)
  else
    none

def audit (env : Environment) (arg : String) : IO Json := do
  let base := [("at", toJson arg)]
  let some (module, line) := (match arg.splitOn ":" with
      | [module, line] => line.toNat?.map (module.toName, ·)
      | _ => none)
    | throw <| IO.userError s!"expected <module>:<line>, got {arg}"
  let missing := Json.mkObj (base ++ [("theorem", Json.null)])
  let some index := env.header.moduleNames.findIdx? (· == module) | return missing
  let names := env.header.moduleData[index]!.constNames.filter fun name =>
    nameLine? env name == some line && (env.find? name).any (·.isTheorem)
  let #[name] := names | return missing
  let type := (env.find? name).get!.type
  let statement ← match parseStatement type with
    | some (kind, claim, design) =>
      if claim.isConst && design.isConst then
        pure [("kind", toJson kind), ("claim", ← describe env claim.constName!),
          ("design", ← describe env design.constName!)]
      else
        pure [("kind", toJson kind)]
    | none => pure []
  return Json.mkObj (base ++ statement ++ [("theorem", toJson name.toString),
    ("axioms", toJson ((axiomsOf env name).map (·.toString)))])

/-- The first constant that the template's declarations depend on and that `env` lacks or defines
differently. The template is elaborated here, on Lean's own modules only, so nothing in the design
directory affects it. -/
def templateDifference (env : Environment) (template : System.FilePath) : IO (Option Name) := do
  unsafe enableInitializersExecution
  let some expected ← Elab.runFrontend (← IO.FS.readFile template) {} template.toString `DesignProof
    | throw <| IO.userError s!"{template} does not compile"
  let defined := expected.constants.foldStage2 (fun names name _ => names.push name) #[]
  return (closure expected defined).find? fun name => env.find? name != expected.find? name

def main (args : List String) : IO UInt32 := do
  let template :: args := args | throw <| IO.userError "expected <template> <module>:<line>..."
  let sysroot ← findSysroot
  let toolchain ← getLibDir sysroot
  -- Searching the toolchain first keeps a project file from standing in for one of Lean's modules.
  initSearchPath sysroot [toolchain]
  let env ← importModules #[{ module := `Design }] {}
  for arg in args do
    IO.println (← audit env arg).compress
  let difference ← templateDifference env template
  -- Recheck every declaration that is not from the toolchain on top of the toolchain's modules only.
  let mut trusted : Array Import := #[]
  let mut declarations : Std.HashMap Name ConstantInfo := {}
  for module in env.header.moduleNames, data in env.header.moduleData do
    if (← findOLean module) == modToFilePath toolchain module "olean" then
      trusted := trusted.push { module }
    else
      for name in data.constNames do
        declarations := declarations.insert name (env.find? name).get!
  let kernel ← try
      -- `Init` declares the allowed axioms and the definitions that the kernel computes with.
      unless trusted.any (·.module == `Init) do throw <| IO.userError "Design does not import Init from the Lean toolchain"
      let base ← importModules trusted {}
      discard <| base.toKernelEnv.replay declarations
      pure "ok"
    catch error => pure error.toString
  IO.println (Json.mkObj [("template", toJson (difference.map (·.toString))), ("kernel", toJson kernel)]).compress
  return 0
