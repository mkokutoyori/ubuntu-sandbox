local labels = {
  sql = "SQL",
  plsql = "SQL",
  rman = "RMAN",
  console = "Console",
  sqlplus = "SQL*Plus",
  powershell = "PowerShell",
  bash = "Console",
  shell = "Console",
  text = "Texte",
  ini = "Fichier",
  fortios = "FortiOS",
  ios = "Cisco IOS",
  vrp = "Huawei VRP",
}

local plain = { rman = true, console = true, sqlplus = true, powershell = true, text = true, ini = true, fortios = true, ios = true, vrp = true }

function CodeBlock(block)
  local language = block.classes[1]
  local label = (language and labels[language]) or "Console"
  local kind = language or "console"
  if language and plain[language] then
    block.classes = { "plain" }
  elseif not language then
    block.classes = { "plain" }
  end
  return pandoc.Div({
    pandoc.Div({ pandoc.Plain({ pandoc.Str("Code : " .. label) }) }, pandoc.Attr("", { "code-label" })),
    block,
  }, pandoc.Attr("", { "code", "code-" .. kind }))
end

local boxes = {
  info = true,
  warning = true,
  question = true,
  error = true,
  remember = true,
  audit = true,
}

local passedThrough = {
  ["part-intro"] = true,
  ["exam-question"] = true,
  ["exam-answer"] = true,
}

function Div(div)
  if div.classes:includes("summary") then
    local content = { pandoc.Div({ pandoc.Plain({ pandoc.Str("En résumé") }) }, pandoc.Attr("", { "summary-title" })) }
    for _, block in ipairs(div.content) do table.insert(content, block) end
    return pandoc.Div(content, pandoc.Attr(div.identifier, { "summary" }))
  end
  for _, class in ipairs(div.classes) do
    if boxes[class] then
      return pandoc.Div({
        pandoc.Div({}, pandoc.Attr("", { "box-icon" })),
        pandoc.Div(div.content, pandoc.Attr("", { "box-body" })),
      }, pandoc.Attr(div.identifier, { "box", "box-" .. class }))
    end
    if not passedThrough[class] then error("the layout has no block named '" .. class .. "'") end
  end
  return nil
end

function Table(element)
  local columns = {}
  for _, column in ipairs(element.colspecs) do table.insert(columns, { column[1], nil }) end
  element.colspecs = columns
  return element
end

local NO_BREAK_SPACE = "\u{00A0}"

local function opensWithHighPunctuation(element)
  return element ~= nil and element.t == "Str" and (element.text:match("^[?!:;%%]") ~= nil or element.text:sub(1, #"»") == "»" or element.text:sub(1, #"€") == "€")
end

local function splitsAnAmount(before, after)
  return before ~= nil and after ~= nil and before.t == "Str" and after.t == "Str"
    and before.text:match("%d$") ~= nil and after.text:match("^%d%d%d%f[%D]") ~= nil
end

local function closesWithOpeningGuillemet(element)
  return element ~= nil and element.t == "Str" and element.text:sub(-#"«") == "«"
end

function Inlines(inlines)
  for index = #inlines, 1, -1 do
    local element = inlines[index]
    if element.t == "Space" and (opensWithHighPunctuation(inlines[index + 1]) or closesWithOpeningGuillemet(inlines[index - 1]) or splitsAnAmount(inlines[index - 1], inlines[index + 1])) then
      inlines[index] = pandoc.Str(NO_BREAK_SPACE)
    end
  end
  return inlines
end
