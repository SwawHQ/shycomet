import fs from 'node:fs';
import path from 'node:path';

// Listed pages and unlisted HTML pages share the same URL and aggregate checks.
const checkReferences=`
{{- if and .IsPage (eq (trim (printf "%v" (.Params.url | default "")) " \\r\\n\\t") "") -}}
  {{- errorf "Build failed: page %q (title: %q) requires a non-empty url field." .File.Path .Title -}}
{{- else if and (hasSuffix .Layout "-all") .Params.aggregate -}}
  {{- $target := .Site.GetPage .Params.aggregate -}}
  {{- if not $target -}}
    {{- errorf "List page %s cannot resolve aggregate: %s." .RelPermalink .Params.aggregate -}}
  {{- else if ne $target.Kind "section" -}}
    {{- errorf "Article collection %s must reference an ordinary section." .RelPermalink -}}
  {{- end -}}
{{- end -}}`;

// Hugo renders the shared robots.txt for the first language by weight.
// On multiple hosts, also run the site-wide checks only for that language.
// Adapters with render: link can expose an HTML URL without rendering it.
// Compare the targets only after all languages have finished writing HTML.
export const siteChecks=marker=>`
{{- if eq site.Language.Lang (index hugo.Sites 0).Language.Lang -}}
  {{- partial "entry-baseof/audit-content-icons.html" . -}}
  {{- range hugo.Sites -}}
    {{- partial "entry-baseof/audit-column-urls.html" . -}}
    {{- $directory := partialCached "feature-browse/directory/index.html" . .Language.Lang -}}
    {{- range .Pages -}}
      {{- if partial "feature-browse/is-rendered-html.html" . -}}${checkReferences}{{- end -}}
    {{- end -}}
  {{- end -}}
  {{- with (templates.Defer (dict "data" hugo.Sites)) -}}
    {{- range . -}}
      {{- range .Store.Get "shyc.structure.targets" -}}
        {{- if not (.Store.Get "shyc.structure.html") -}}
          {{- errorf "Content adapter %s: navigation or translation target %s (%s) has no HTML output. For render: link, pass the same build map as params.build in AddPage." .File.Path .Path .Language.Lang -}}
        {{- end -}}
      {{- end -}}
    {{- end -}}
    ${marker}
  {{- end -}}
{{- end -}}`;

// Temporary layouts record adapter outputs and check pages missing from .Pages.
// Keep one byte per output so Hugo can detect duplicate target paths.
export const pageChecks=`
{{- partial "system-delivery/assert-content-path.html" . -}}
{{- if and .File .File.IsContentAdapter -}}{{- .Store.Set "shyc.structure.html" true -}}{{- end -}}
{{- $targets := slice | append .Translations -}}
{{- /* Articles can show the root menu even when the homepage only outputs RSS. */ -}}
{{- if not (.Site.Store.Get "shyc.structure.menu") -}}
  {{- if or (not .IsHome) (eq .Layout "page-root-navigation") (partial "entry-baseof/home-navigation.html" .) -}}
    {{- $targets = $targets | append (partial "feature-browse/navigation/root/pages.html" .) -}}
    {{- .Site.Store.Set "shyc.structure.menu" true -}}
  {{- end -}}
{{- end -}}
{{- /* Read-only columns are only published for a breadcrumb or an article source. */ -}}
{{- $columns := slice -}}
{{- if .IsPage -}}
  {{- $columns = partial "feature-browse/navigation/source/for-article.html" . -}}
{{- else if and (or .IsSection .IsHome) (partial "feature-browse/collection/config.html" (dict "page" .)).sortable -}}
  {{- $columns = slice . -}}
{{- end -}}
{{- if in (.Params.slots | default slice) "breadcrumb" -}}
  {{- range ($columns | append .) -}}
    {{- $columns = $columns | append (where .Ancestors "Kind" "section") -}}
  {{- end -}}
{{- end -}}
{{- range $columns -}}
  {{- if .Store.Get "shyc.structure.column" -}}{{- continue -}}{{- end -}}
  {{- .Store.Set "shyc.structure.column" true -}}
  {{- if .Params.aggregate -}}
    {{- $members := partial "feature-browse/collection/members.html" . -}}
    {{- $sections := cond (isset $members "sections") $members.sections .Sections -}}
    {{- $targets = $targets | append $sections | append $members.direct -}}
  {{- else -}}
    {{- $members := partial "feature-browse/directory/members.html" . -}}
    {{- $targets = $targets | append .Sections | append $members.direct -}}
  {{- end -}}
{{- end -}}
{{- range $targets -}}
  {{- if and .File .File.IsContentAdapter (partial "feature-browse/is-rendered-html.html" .) -}}
    {{- .Site.Store.SetInMap "shyc.structure.targets" .Path . -}}
  {{- end -}}
{{- end -}}
{{- if in (slice "local" "never") (index (.Params.build | default dict) "list") -}}
  ${checkReferences}
  {{- partial "feature-browse/collection/assert-url.html" . -}}
  {{- partial "feature-browse/navigation/assert-structure.html" . -}}
  {{- $refs := partial "feature-browse/directory/refs.html" . -}}
  {{- partial "entry-baseof/assert-page-icons.html" . -}}
{{- end -}}.`;

// A disabled or shadowed template can leave Hugo's exit status at zero.
// Multi-host sites put their outputs under the corresponding language directory.
export function verifyAudit(output,marker) {
  const roots=[output];
  if(fs.existsSync(output)) {
    for(const item of fs.readdirSync(output,{withFileTypes:true})) {
      if(item.isDirectory())roots.push(path.join(output,item.name));
    }
  }
  let count=0;
  for(const root of roots) {
    const file=path.join(root,'robots.txt');
    if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile())count+=fs.readFileSync(file,'utf8').split(marker).length-1;
  }
  if(count!==1)throw new Error('Expected one completed structure check, found '+count+'.');
}
