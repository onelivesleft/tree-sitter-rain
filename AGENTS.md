# Working on tree-sitter-rain

[README.md](README.md) says what it reads and how to build it. The language is
'rain (`C:\rain`, whose own `AGENTS.md` says how to write it), and rain's suite
checks this grammar against it (`tests/tree_sitter.rain` there).

## Only 'rain

The grammar is JavaScript, its scanner C and Zed's extension Rust, as
tree-sitter and Zed have them. Write everything else in 'rain, the throwaway
too: a script to read a file, convert one or count something is a `.rain` file
(in a scratch folder), run with `rain -run file.rain`. Don't switch to Python,
Node or another language because it has a library for something: `rain
-query:modules WORD` finds rain's modules whose description holds a word, and
`rain -query:module Name` gives one's interface. If 'rain has no module for it,
that module is wanted: say which is missing and offer to make it in `C:\rain`,
where every project can use it, rather than working round it here. A hook
(`C:\rain\tools\rain_only`) refuses Python in a project with this section.
