# Public owner contact details

Current offer and privacy source documents omit the owner's home/postal
address. Keep business name, registration/tax identifiers and the electronic
contact channel. Processor company addresses in the data-processing consent
are separate and must not be removed by this change.

Rebuild both app legal content and **all** public pages after source changes:

```sh
npm run build:legal
npm run build:site
```

The site builder also redacts owner-address fields in existing archived HTML.
Their old URLs remain available. Such public copies are address-redacted
representations: an old consent hash identifies the original document, not
byte-identical redacted HTML. Preserve originals only in protected backups,
outside publicly served paths.

The regression suite checks newly rendered pages, archived HTML and generated
app legal modules. Removal from active pages does not erase browser/search
caches or public source-control history. Purging history is a separate,
potentially destructive decision, not an ordinary document release step.

Server-only historical pages and a separately maintained landing homepage
must be inventoried too. A repository-only scan cannot prove live-site
redaction. Publish under a lock, preserve unrelated files, verify every
served HTML page and the current application bundle, and retain rollback.

Legal-version registration is separate from monetary activation. The offer
publication migration never enables checkout, renewals, workers or signup.
