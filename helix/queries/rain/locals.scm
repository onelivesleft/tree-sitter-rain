[
  (source_file)
  (block)
  (procedure)
  (for_statement)
  (case_clause)
] @local.scope

(constant_declaration name: (identifier) @local.definition)
(variable_declaration name: (identifier) @local.definition)
(binding name: (identifier) @local.definition)
(switch name: (identifier) @local.definition)
(for_statement name: (identifier) @local.definition)
(parameter name: (identifier) @local.definition)
(inline_parameters (identifier) @local.definition)
(variadic name: (identifier) @local.definition)
(result name: (identifier) @local.definition)

(identifier) @local.reference
