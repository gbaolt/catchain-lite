"use client"

import * as React from "react"
import { CheckIcon, FileUpIcon, FileWarningIcon, MinusIcon, XIcon } from "lucide-react"

import { HexValue } from "@/components/hex-value"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { compareDigest, type DigestKind, type DigestReference } from "@/lib/chain"

const DOCUMENT_LABELS: Record<DigestKind, string> = {
  registration: "Project design document",
  validation: "Validation report",
  monitoring: "Monitoring report",
  verification: "Verification report",
}

type Result =
  | { status: "idle" }
  | { status: "checking"; fileName: string }
  | { status: "match" | "mismatch"; fileName: string }
  | { status: "file-error"; fileName: string }

type DocumentCheckProps = {
  /** Digest references of one project, as digestReferences returns them. */
  references: DigestReference[]
}

/**
 * Hashes a local file with Web Crypto and compares it with the digest one event
 * logged. The file never leaves the browser: nothing here makes a request.
 */
export function DocumentCheck({ references }: DocumentCheckProps) {
  // Only events that happened can be checked; a later stage has no reference yet.
  const recorded = references.filter((r) => r.ref !== null)
  const [kind, setKind] = React.useState<DigestKind>(recorded.at(-1)?.kind ?? "registration")
  const [result, setResult] = React.useState<Result>({ status: "idle" })
  const inputRef = React.useRef<HTMLInputElement>(null)
  // Ignores a hash that finishes after the reader picked another file or event.
  const latest = React.useRef(0)

  const selected = recorded.find((r) => r.kind === kind) ?? recorded[0]
  if (selected === undefined) return null
  const label = DOCUMENT_LABELS[selected.kind]

  function choose(next: DigestKind) {
    latest.current += 1
    setKind(next)
    setResult({ status: "idle" })
  }

  async function check(file: File, digest: NonNullable<DigestReference["digest"]>) {
    const run = ++latest.current
    setResult({ status: "checking", fileName: file.name })
    let next: Result
    try {
      const match = await compareDigest(await file.arrayBuffer(), digest)
      next = { status: match === "match" ? "match" : "mismatch", fileName: file.name }
    } catch {
      next = { status: "file-error", fileName: file.name }
    }
    if (run === latest.current) setResult(next)
  }

  function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Clearing lets the same file be chosen again after a change.
    event.target.value = ""
    if (file && selected?.digest) void check(file, selected.digest)
  }

  return (
    <FieldGroup className="gap-4">
      <Field>
        <FieldLabel htmlFor="document-kind">Recorded document</FieldLabel>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Select<DigestKind>
            value={selected.kind}
            onValueChange={(value) => {
              if (value !== null) choose(value)
            }}
            items={recorded.map((r) => ({ value: r.kind, label: DOCUMENT_LABELS[r.kind] }))}
          >
            <SelectTrigger id="document-kind" className="w-56 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {recorded.map((r) => (
                <SelectItem key={r.kind} value={r.kind}>
                  {DOCUMENT_LABELS[r.kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            aria-label={`PDF file to check against the ${label.toLowerCase()}`}
            className="sr-only"
            aria-hidden
            tabIndex={-1}
            disabled={selected.digest === null}
            onChange={onFile}
          />
          <Button
            onClick={() => inputRef.current?.click()}
            disabled={selected.digest === null || result.status === "checking"}
          >
            <FileUpIcon data-icon="inline-start" />
            {result.status === "idle" || result.status === "checking" ? "Choose PDF" : "Check another PDF"}
          </Button>
        </div>
        <FieldDescription>Your PDF stays in this browser. Only its SHA-256 hash is compared.</FieldDescription>
      </Field>
      <div role="status" aria-live="polite" aria-label="Document check result" className="flex min-w-0 flex-col gap-2 bg-muted p-4 text-xs">
        <Outcome result={result} reference={selected} label={label} />
      </div>
    </FieldGroup>
  )
}

function Outcome({ result, reference, label }: { result: Result; reference: DigestReference; label: string }) {
  if (reference.digest === null) {
    return (
      <>
        <OutcomeTitle icon={<MinusIcon />} badge="No on-chain hash" title={label} />
        <p>This event has no recorded document hash, so there is nothing to compare.</p>
      </>
    )
  }
  const digest = <HexValue value={reference.digest} label={`${label.toLowerCase()} hash`} />
  switch (result.status) {
    case "idle":
      return (
        <>
          <OutcomeTitle icon={<FileUpIcon />} title={label} />
          <p>Choose a PDF to compare with the recorded SHA-256 hash.</p>
          {digest}
        </>
      )
    case "checking":
      return (
        <>
          <OutcomeTitle icon={<FileUpIcon />} title={label} file={result.fileName} />
          <p>Hashing the PDF in this browser.</p>
        </>
      )
    case "match":
      return (
        <>
          <OutcomeTitle icon={<CheckIcon />} badge="Match" title={label} file={result.fileName} />
          <p>The PDF and recorded document have identical bytes.</p>
          {digest}
        </>
      )
    case "mismatch":
      return (
        <>
          <OutcomeTitle icon={<XIcon />} badge="Mismatch" destructive title={label} file={result.fileName} />
          <p>The PDF differs from the recorded SHA-256 hash.</p>
          {digest}
        </>
      )
    case "file-error":
      return (
        <>
          <OutcomeTitle icon={<FileWarningIcon />} badge="File error" destructive title={label} file={result.fileName} />
          <p>The browser could not read this file. Choose a readable PDF.</p>
        </>
      )
  }
}

// The destructive badge's tint on the muted result panel measured 3.63:1 light and 3.84:1 dark.
// A solid destructive fill with background-colored text clears 4.5:1 in both themes.
const FAILED_OUTCOME = "bg-destructive text-background dark:bg-destructive"

function OutcomeTitle({
  icon,
  badge,
  destructive = false,
  title,
  file,
}: {
  icon: React.ReactNode
  badge?: string
  destructive?: boolean
  title: string
  file?: string
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 [&>svg]:size-4 [&>svg]:shrink-0">
      {icon}
      {badge === undefined ? null : (
        <Badge variant={destructive ? "destructive" : "secondary"} className={destructive ? FAILED_OUTCOME : undefined}>
          {badge}
        </Badge>
      )}
      <span className="font-medium">{title}</span>
      {file === undefined ? null : <span className="min-w-0 truncate">{file}</span>}
    </div>
  )
}
