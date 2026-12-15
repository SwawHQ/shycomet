import fs from 'node:fs';
import path from 'node:path';

// Custom layouts can bypass baseof. Check listed pages through the site,
// and keep the same checks on the unlisted HTML path below.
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
export const siteChecks=marker=>`
{{- if eq site.Language.Lang (index hugo.Sites 0).Language.Lang -}}
  {{- partial "entry-baseof/audit-content-icons.html" . -}}
  {{- range hugo.Sites -}}
    {{- partial "entry-baseof/audit-column-urls.html" . -}}
    {{- $directory := partial "feature-browse/directory/index.html" . -}}
    {{- range .Pages -}}
      {{- if partial "feature-browse/is-rendered-html.html" . -}}${checkReferences}{{- end -}}
    {{- end -}}
  {{- end -}}
  ${marker}
{{- end -}}`;

// Pages omitted from .Pages still run baseof. Leave one byte in each HTML
// output so Hugo can detect two pages publishing to the same path.
export const pageChecks=`
{{- if in (slice "local" "never") (index (.Params.build | default dict) "list") -}}
  ${checkReferences}
  {{- partial "feature-browse/collection/assert-url.html" . -}}
  {{- partial "feature-browse/navigation/assert-structure.html" . -}}
  {{- $map := partial "feature-browse/directory/assert-map-resources.html" . -}}
  {{- $page := . -}}
  {{- range $field := slice "icon" "list_icon_folder" "list_icon_file" -}}
    {{- if isset $page.Params $field -}}
      {{- if and $page.IsPage (ne $field "icon") -}}
        {{- errorf "Build failed: %s declares %s, which is only supported on list pages; articles may declare icon." $page.RelPermalink $field -}}
      {{- end -}}
      {{- $icon := partial "system-ui/icon/page-value.html" (dict "page" $page "value" (index $page.Params $field) "context" (printf "%s %s" $page.RelPermalink $field)) -}}
    {{- end -}}
  {{- end -}}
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
