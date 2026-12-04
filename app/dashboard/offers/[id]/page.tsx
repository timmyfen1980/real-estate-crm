'use client'

/* eslint-disable @typescript-eslint/no-explicit-any */
// Prepare an Offer — the offer workspace. Walks the intake on one page,
// pre-fills from an MLS# lookup when it can, lets the agent pick clauses
// from Tim's library (the Standard Offer Clauses always go in), and
// generates EDITABLE Form 100 + Form 801 PDFs via /api/offers/generate.

import { useEffect, useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import library from '@/lib/clauseLibrary.json'

const LIB = library as any
const BROKERAGE = 'RE/MAX Hallmark First Group Realty Ltd.'
// Team directory for the agent pickers — picking a name fills the
// phone too, where we have it.
const TEAM_AGENTS = [
  { name: 'Tim Fennessey', phone: '905 493-7355', email: 'tim@thefcgroup.ca' },
  { name: 'Aidan Comeau', phone: '289 388-6386', email: 'aidan@thefcgroup.ca' },
  { name: 'Beth Nickle', phone: '905 668-3800', email: 'beth@thefcgroup.ca' },
]
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function todayToronto(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
}

function splitDate(iso: string) {
  if (!iso) return { day: '', month: '', year: '' }
  const [y, m, d] = iso.split('-')
  return {
    day: d || '',
    month: MONTHS[Number(m) - 1] || '',
    year: (y || '').slice(2),
  }
}

function lines(text: string): string[] {
  return text
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

const inputCls = 'w-full border p-3 rounded-md'
// Amber highlight for a required field that's still empty, so nothing
// gets missed before generating (Tim, 2026-10-21).
const miss = (v: string) =>
  !v || !String(v).trim()
    ? { borderColor: '#f59e0b', backgroundColor: '#fffbeb' }
    : undefined
const labelCls = 'text-sm font-medium'
const sectionCls = 'space-y-4'
const h2Cls = 'text-lg font-semibold'

export default function PrepareOfferPage() {
  // Package workspace state (this page IS one offer package — the tabs
  // across the top are its forms, all fed by the same answers below)
  const params = useParams()
  const packageId = String((params as any)?.id || '')
  const [tab, setTab] = useState<'offer' | '801' | 'coop' | 'nof' | 'waiver' | 'amend' | 'disclosure' | 'rep' | 'listing' | 'remove' | 'release' | 'consent' | 'lstadmin' | 'library' | 'files'>('offer')
  const apsFormRef = useRef('100')
  const [pkgLoaded, setPkgLoaded] = useState(false)
  const [pkgStatus, setPkgStatus] = useState('draft')
  const [pkgDocs, setPkgDocs] = useState<any[]>([])
  const [pkgClient, setPkgClient] = useState<any>(null)
  const [pkgPreset, setPkgPreset] = useState('')
  const [dealLinked, setDealLinked] = useState<any>(null)
  const [dealSuggestions, setDealSuggestions] = useState<any[]>([])
  const [dealPrefill, setDealPrefill] = useState<any>(null)
  const [dealPanel, setDealPanel] = useState(false)
  const [dealBusy, setDealBusy] = useState(false)
  const [dealNote, setDealNote] = useState('')
  const [dealTypeSel, setDealTypeSel] = useState('buyer')
  // iinked Sign (Syngrafii) — editor-first send flow (Tim, 2026-10-21)
  const [synInfo, setSynInfo] = useState<any>(null)
  const [synOpen, setSynOpen] = useState(false)
  const [synSigners, setSynSigners] = useState<{ name: string; email: string }[]>([])
  const [synPaths, setSynPaths] = useState<string[]>([])
  const [synBusy, setSynBusy] = useState(false)
  const [synChecking, setSynChecking] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [previewName, setPreviewName] = useState('')
  const [actionNote, setActionNote] = useState('')
  const [confirmRemove, setConfirmRemove] = useState('')
  const [coopRepresentation, setCoopRepresentation] = useState('coop')
  const [coopPayBasis, setCoopPayBasis] = useState('mls')
  const [coopPayText, setCoopPayText] = useState('')
  const [coopShare, setCoopShare] = useState('')
  const [coopBasis, setCoopBasis] = useState('of the purchase price')
  // Post-acceptance forms (124 Notice of Fulfillment / 123 Waiver):
  // which conditions the notice covers, any extra text printed after
  // the quoted conditions, and the DATED line (defaults to today).
  const [fulConditions, setFulConditions] = useState<string[]>([])
  const [fulExtra, setFulExtra] = useState('')
  const [fulPlace, setFulPlace] = useState('')
  const [fulDate, setFulDate] = useState(todayToronto())
  const [wavConditions, setWavConditions] = useState<string[]>([])
  const [wavExtra, setWavExtra] = useState('')
  const [wavPlace, setWavPlace] = useState('')
  const [wavDate, setWavDate] = useState(todayToronto())
  const [amdDelete, setAmdDelete] = useState('')
  const [amdInsert, setAmdInsert] = useState('')
  const [amdBy, setAmdBy] = useState('Buyer')
  const [amdTime, setAmdTime] = useState('11:59 p.m.')
  const [amdDate, setAmdDate] = useState(() =>
    new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
  )
  const [dscRegistrant, setDscRegistrant] = useState('')
  const [dscDesignation, setDscDesignation] = useState('Salesperson')
  const [dscBrokerage, setDscBrokerage] = useState('')
  const [dscExplanation, setDscExplanation] = useState('')
  const [dscFacts, setDscFacts] = useState('')
  // Representation agreements (371 Buyer / 372 Tenant — Batch A):
  // the answers feed deal.rep and the shared buildRepForm engine.
  const [repKind, setRepKind] = useState<'371' | '372'>('371')
  const [repClient1, setRepClient1] = useState('')
  const [repClient2, setRepClient2] = useState('')
  const [repClientAddress, setRepClientAddress] = useState('')
  const [repMunicipality, setRepMunicipality] = useState('')
  const [repPostal, setRepPostal] = useState('')
  const [repBrokerageAddress, setRepBrokerageAddress] = useState('')
  const [repBrokerageAddress2, setRepBrokerageAddress2] = useState('')
  const [repBrokeragePhone, setRepBrokeragePhone] = useState('')
  const [repRep1, setRepRep1] = useState('')
  const [repRep2, setRepRep2] = useState('')
  const [repStartDate, setRepStartDate] = useState(todayToronto())
  const [repStartTime, setRepStartTime] = useState('')
  const [repEndDate, setRepEndDate] = useState('')
  const [repPropType, setRepPropType] = useState('')
  const [repGeo, setRepGeo] = useState('')
  const [repCommPct, setRepCommPct] = useState('2.5')
  const [repCommOther, setRepCommOther] = useState('')
  const [repCommLease, setRepCommLease] = useState('')
  const [repHoldover, setRepHoldover] = useState('90')
  const [repSchedA, setRepSchedA] = useState('')
  // Listing agreements (271 Seller / 272 Landlord — Batch B):
  // answers feed deal.listing and buildListingForm.
  const [lstKind, setLstKind] = useState<'271' | '272'>('271')
  const [lstClient1, setLstClient1] = useState('')
  const [lstClient2, setLstClient2] = useState('')
  const [lstProperty, setLstProperty] = useState('')
  const [lstRep1, setLstRep1] = useState('')
  const [lstRep2, setLstRep2] = useState('')
  const [lstBrokerageAddress, setLstBrokerageAddress] = useState('')
  const [lstBrokeragePhone, setLstBrokeragePhone] = useState('')
  const [lstStartDate, setLstStartDate] = useState(todayToronto())
  const [lstStartTime, setLstStartTime] = useState('')
  const [lstEndDate, setLstEndDate] = useState('')
  const [lstPrice, setLstPrice] = useState('')
  const [lstPriceWords, setLstPriceWords] = useState('')
  const [lstTotalPct, setLstTotalPct] = useState('5')
  const [lstTotalOther, setLstTotalOther] = useState('')
  const [lstTotalText, setLstTotalText] = useState('')
  const [lstCoopPct, setLstCoopPct] = useState('2.5')
  const [lstCoopOther, setLstCoopOther] = useState('')
  const [lstCoopText, setLstCoopText] = useState('')
  const [lstPurchPct, setLstPurchPct] = useState('')
  const [lstPurchOther, setLstPurchOther] = useState('')
  const [lstHoldover, setLstHoldover] = useState('90')
  const [lstSchedA, setLstSchedA] = useState('')
  // Batch D — 121 Notice to Remove Condition(s): answers in deal.removal.
  const [remTime, setRemTime] = useState('11:59 p.m.')
  const [remDate, setRemDate] = useState(todayToronto())
  const [remConditions, setRemConditions] = useState('')
  // Batch D — 122 Mutual Release: answers in deal.release.
  const [relDeposit, setRelDeposit] = useState('')
  const [relDepositWords, setRelDepositWords] = useState('')
  const [relPayable1, setRelPayable1] = useState('')
  const [relPayable2, setRelPayable2] = useState('')
  const [relBrokListing, setRelBrokListing] = useState('')
  const [relBrokCoop, setRelBrokCoop] = useState('')
  const [relIrrevBy, setRelIrrevBy] = useState('Buyer')
  const [relIrrevTime, setRelIrrevTime] = useState('11:59 p.m.')
  const [relIrrevDate, setRelIrrevDate] = useState(() =>
    new Date(Date.now() + 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })
  )
  // Batch D — 325/326/328 Multiple Representation Consent: deal.consent.
  const [cstKind, setCstKind] = useState<'325' | '326' | '328'>('326')
  const [cstParty, setCstParty] = useState('')
  const [cstBrokerage, setCstBrokerage] = useState('')
  const [cstProperty, setCstProperty] = useState('')
  const [cstComments, setCstComments] = useState('')
  // Batch D — listing admin (240/241/242 sale, 212/213/214 lease):
  // answers in deal.listing_admin.
  const [admKind, setAdmKind] = useState<'sale' | 'lease'>('sale')
  const [admAction, setAdmAction] = useState<'amend' | 'suspend' | 'cancel'>('amend')
  const [admParty, setAdmParty] = useState('')
  const [admBrokerage, setAdmBrokerage] = useState('')
  const [admProperty, setAdmProperty] = useState('')
  const [admMls, setAdmMls] = useState('')
  const [admLbr, setAdmLbr] = useState('')
  const [admInterboard, setAdmInterboard] = useState('')
  const [admBoard, setAdmBoard] = useState('')
  const [admListingExpiry, setAdmListingExpiry] = useState('')
  const [admAgreementExpiry, setAdmAgreementExpiry] = useState('')
  const [admCurrentPrice, setAdmCurrentPrice] = useState('')
  const [admNewPrice, setAdmNewPrice] = useState('')
  const [admCurrentExpiry, setAdmCurrentExpiry] = useState('')
  const [admNewExpiry, setAdmNewExpiry] = useState('')
  const [admAmendA, setAdmAmendA] = useState('')
  const [admAmendB, setAdmAmendB] = useState('')
  const [admSuspFrom, setAdmSuspFrom] = useState('')
  const [admSuspUntil, setAdmSuspUntil] = useState('')
  const [admReasons, setAdmReasons] = useState('')
  const admFormFor = (): string =>
    admKind === 'sale'
      ? admAction === 'amend'
        ? '240'
        : admAction === 'suspend'
          ? '241'
          : '242'
      : admAction === 'amend'
        ? '212'
        : admAction === 'suspend'
          ? '213'
          : '214'
  const [synSends, setSynSends] = useState<any[]>([])
  const pkgFileRef = useRef<HTMLInputElement>(null)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSavedSig = useRef('')
  // PDF autosave (Tim, 2026-10-21): the answers autosaved, but a form's
  // PDF only entered the package on an explicit Save — so a package
  // could show Schedule B and the 320 yet no Form 100. Now the current
  // form's PDF saves itself too: on tab switch, when the page is
  // hidden/left, and at most every ~45s while editing.
  const pdfSig = useRef<Record<string, string>>({})
  const pdfLastAt = useRef<Record<string, number>>({})
  const pdfBusy = useRef(false)
  const sigRef = useRef('')
  const tabRef = useRef(tab)
  const [saveState, setSaveState] = useState('')
  // Agent pickers: defaults above, but phone numbers are read live
  // from each person's profile (Account page) so they're kept in
  // exactly one place.
  const [teamAgents, setTeamAgents] = useState(TEAM_AGENTS)
  // Deep link from the Offers page ("Add from the team library" picker):
  // /dashboard/offers/<id>#waiver opens that later-stage form directly.
  useEffect(() => {
    const h = window.location.hash.replace('#', '')
    if (h === 'nof' || h === 'waiver' || h === 'amend' || h === 'disclosure' || h === 'rep' || h === 'listing') {
      setTab(h)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Deep link from the Offers page: /dashboard/offers/<id>#sign opens the
  // iinked Sign panel (same signer/document prefill as the button) and
  // scrolls to it, once the package has loaded.
  const signLinkHandled = useRef(false)
  useEffect(() => {
    if (signLinkHandled.current) return
    if (window.location.hash.replace('#', '') !== 'sign') return
    if (pkgDocs.length === 0 && !synInfo) return
    signLinkHandled.current = true
    const names = [...buyers, ...sellers].map((s) => String(s || '').trim()).filter(Boolean)
    setSynSigners(names.map((name) => ({ name, email: '' })))
    setSynPaths(
      pkgDocs
        .filter((d) => !d.signed && String(d.filename || '').toLowerCase().endsWith('.pdf'))
        .map((d) => d.path)
    )
    setSynOpen(true)
    setTimeout(() => {
      document.getElementById('sign')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 150)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pkgDocs, synInfo])
  useEffect(() => {
    ;(async () => {
      try {
        const res = await fetch('/api/offers/team')
        const data = await res.json()
        if (data.ok && Array.isArray(data.team) && data.team.length > 0) {
          // The directory is the ACTIVE account's own members (the
          // route resolves it) — never another account's people. The
          // hardcoded defaults above only fill gaps for people the
          // route returns under the same name.
          setTeamAgents(
            data.team
              .filter((t: any) => (t.name || '').trim())
              .map((t: any) => {
                const fallback = TEAM_AGENTS.find(
                  (a) => a.name.toLowerCase() === (t.name || '').trim().toLowerCase()
                )
                return {
                  name: t.name,
                  phone: t.phone || fallback?.phone || '',
                  email: t.email || fallback?.email || '',
                }
              })
          )
        }
      } catch {
        /* the defaults stand */
      }
    })()
  }, [])
  // MLS prefill

  // Property
  const [address, setAddress] = useState('')
  const [city, setCity] = useState('')
  const [municipality, setMunicipality] = useState('')
  const [municipalityType, setMunicipalityType] = useState('')
  const [mlsNum, setMlsNum] = useState('')
  const [legalDescription, setLegalDescription] = useState('')
  const [pin, setPin] = useState('')
  const [frontage, setFrontage] = useState('')
  const [depth, setDepth] = useState('')
  const [frontageUnit, setFrontageUnit] = useState('feet')
  const [depthUnit, setDepthUnit] = useState('feet')
  const [frontageSide, setFrontageSide] = useState('')
  const [frontageStreet, setFrontageStreet] = useState('')
  const [propertyType, setPropertyType] = useState<'freehold' | 'condo' | 'coop'>('freehold')
  // Form 101 (condominium) answers
  const [cdUnitType, setCdUnitType] = useState('')
  const [cdUnitNo, setCdUnitNo] = useState('')
  const [cdCorp, setCdCorp] = useState('')
  const [cdPlan, setCdPlan] = useState('')
  const [cdLevel, setCdLevel] = useState('')
  const [cdBuilding, setCdBuilding] = useState('')
  const [cdParkingNo, setCdParkingNo] = useState('')
  const [cdParkingLevel, setCdParkingLevel] = useState('')
  const [cdLockerNo, setCdLockerNo] = useState('')
  const [cdLockerLevel, setCdLockerLevel] = useState('')
  const [cdCommonExpenses, setCdCommonExpenses] = useState('')
  const [cdCommonIncludes, setCdCommonIncludes] = useState('')
  const [cdParkingAssigned, setCdParkingAssigned] = useState('')
  const [cdParkingCost, setCdParkingCost] = useState('')
  const [cdPmName, setCdPmName] = useState('')
  const [cdPmAddress, setCdPmAddress] = useState('')
  const [cdPmPhone, setCdPmPhone] = useState('')
  const [cdPmFax, setCdPmFax] = useState('')
  // Form 102 (co-operative) answers
  const [cpUnit, setCpUnit] = useState('')
  const [cpShares, setCpShares] = useState('')
  const [cpCorp, setCpCorp] = useState('')
  const [cpParkingNo, setCpParkingNo] = useState('')
  const [cpParkingLevel, setCpParkingLevel] = useState('')
  const [cpLockerNo, setCpLockerNo] = useState('')
  const [cpLockerLevel, setCpLockerLevel] = useState('')
  const [cpMaintExpenses, setCpMaintExpenses] = useState('')
  const [cpMaintIncludes, setCpMaintIncludes] = useState('')
  const [cpParkingAssigned, setCpParkingAssigned] = useState('')
  const [cpParkingCost, setCpParkingCost] = useState('')
  const [cpApprovalDate, setCpApprovalDate] = useState('')
  const [cpPm, setCpPm] = useState('')

  // Parties
  const [buyers, setBuyers] = useState<string[]>(['', '', '', ''])
  const [sellers, setSellers] = useState<string[]>(['', '', '', ''])
  const setBuyerAt = (i: number, v: string) =>
    setBuyers((prev) => prev.map((x, j) => (j === i ? v : x)))
  const setSellerAt = (i: number, v: string) =>
    setSellers((prev) => prev.map((x, j) => (j === i ? v : x)))

  // Terms
  const [agreementDate, setAgreementDate] = useState(todayToronto())
  const [price, setPrice] = useState('')
  const [deposit, setDeposit] = useState('')
  const [depositDueKind, setDepositDueKind] = useState('')
  const [depositDueText, setDepositDueText] = useState('')
  const [depositHolder, setDepositHolder] = useState(BROKERAGE)
  const [irrevocableBy, setIrrevocableBy] = useState('')
  const [irrevocableTime, setIrrevocableTime] = useState('11:59 p.m.')
  const [irrevocableDate, setIrrevocableDate] = useState(todayToronto())
  const [completionDate, setCompletionDate] = useState('')
  const [titleSearchDate, setTitleSearchDate] = useState('')
  const [hst, setHst] = useState('')

  // Inclusions
  const [chattelsText, setChattelsText] = useState('')
  const [exclusionsText, setExclusionsText] = useState('')
  const [rentals, setRentals] = useState<{ kind: string; desc: string; monthly: string }[]>([])

  // Brokerages + submission (Form 801)
  const [listingBrokerage, setListingBrokerage] = useState(BROKERAGE)
  const [listingAgent, setListingAgent] = useState('')
  const [listingPhone, setListingPhone] = useState('')
  const [listingEmail, setListingEmail] = useState('')
  const [sellingBrokerage, setSellingBrokerage] = useState(BROKERAGE)
  const [sellingAgent, setSellingAgent] = useState('')
  const [sellingPhone, setSellingPhone] = useState('')
  const [sellingEmail, setSellingEmail] = useState('')
  const [submittedVia, setSubmittedVia] = useState('email')
  const [submittedTime, setSubmittedTime] = useState('')
  const [submittedDate, setSubmittedDate] = useState(todayToronto())

  // Clause details
  const [inspectorName, setInspectorName] = useState('')
  const [inspectionDeadline, setInspectionDeadline] = useState('')
  // Condition deadlines — the answers the financing (B) and inspection
  // (C) standard clauses are edited to match at generation time.
  const [finDays, setFinDays] = useState('5')
  const [finTime, setFinTime] = useState('6:00 p.m.')
  const [inspDays, setInspDays] = useState('5')
  const [inspTime, setInspTime] = useState('6:00 p.m.')
  const [schedules, setSchedules] = useState('')
  const [sheetUploaded, setSheetUploaded] = useState(false)
  // Buyer's lawyer (directory-backed)
  const [lawyers, setLawyers] = useState<any[]>([])
  const [lawyerName, setLawyerName] = useState('')
  const [lawyerFirm, setLawyerFirm] = useState('')
  const [lawyerAddress, setLawyerAddress] = useState('')
  const [lawyerEmail, setLawyerEmail] = useState('')
  const [lawyerPhone, setLawyerPhone] = useState('')
  const [lawyerFax, setLawyerFax] = useState('')
  const [sellerLawyerName, setSellerLawyerName] = useState('')
  const [sellerLawyerFirm, setSellerLawyerFirm] = useState('')
  const [sellerLawyerAddress, setSellerLawyerAddress] = useState('')
  const [sellerLawyerEmail, setSellerLawyerEmail] = useState('')
  const [sellerLawyerPhone, setSellerLawyerPhone] = useState('')
  const [sellerLawyerFax, setSellerLawyerFax] = useState('')
  const [showAddLawyer, setShowAddLawyer] = useState(false)
  const [nlName, setNlName] = useState('')
  const [nlFirm, setNlFirm] = useState('')
  const [nlEmail, setNlEmail] = useState('')
  const [nlPhone, setNlPhone] = useState('')
  const [selectedClauses, setSelectedClauses] = useState<string[]>([])
  // Standard Offer Clauses (Tim, 2026-10-21): all seven come
  // PRESELECTED in every offer; unticking one leaves it out of this
  // offer only. Keys are the library's code (or id when it has none).
  const STD_KEYS: string[] = ((LIB.standards || []) as any[]).map((s: any) => s.code || s.id)
  const [stdCodes, setStdCodes] = useState<string[]>(STD_KEYS)
  const toggleStd = (key: string) =>
    setStdCodes((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  const [blankValues, setBlankValues] = useState<Record<string, Record<string, string>>>({})
  const [blankArrays, setBlankArrays] = useState<Record<string, string[]>>({})

  // Generation
  const [generating, setGenerating] = useState(false)
  const [missing, setMissing] = useState<string[]>([])
  const [genError, setGenError] = useState('')
  const [results, setResults] = useState<{ filename: string; url: string }[]>([])

  const [sheetBusy, setSheetBusy] = useState(false)
  const [sheetNote, setSheetNote] = useState('')
  const [schedBFillBusy, setSchedBFillBusy] = useState(false)
  const [schedBFillNote, setSchedBFillNote] = useState('')
  const [partialNote, setPartialNote] = useState('')
  const [packageNote, setPackageNote] = useState('')

  const STANDARD_CHATTELS_TEXT =
    'All existing light fixtures, broadloom where laid. Window coverings, fridge, stove, dishwasher, washer, dryer, air conditioner, furnace and related equipment.'

  const insertStandardChattels = () => {
    setChattelsText((prev) =>
      prev.includes('All existing light fixtures')
        ? prev
        : prev.trim()
          ? `${prev.trim()} ${STANDARD_CHATTELS_TEXT}`
          : STANDARD_CHATTELS_TEXT
    )
  }

  const onSheetUpload = async (file: File | null) => {
    if (!file) return
    setSheetBusy(true)
    setSheetNote('')
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await fetch('/api/offers/listing-extract', { method: 'POST', body: fd })
      const data = await res.json()
      if (!data.ok) {
        setSheetNote(data.error || "Couldn't read that sheet.")
        return
      }
      const f = data.fields || {}
      const filled: string[] = []
      const blank = (cur: string, val: any, setter: (v: string) => void, label: string) => {
        if (!cur.trim() && val !== undefined && val !== null && String(val).trim()) {
          setter(String(val))
          filled.push(label)
        }
      }
      if (Array.isArray(f.seller_names) && f.seller_names.length) {
        setSellers((prev) => {
          const next = [...prev]
          let used = false
          for (const name of f.seller_names) {
            const slot = next.findIndex((x) => !x.trim())
            if (slot === -1) break
            next[slot] = String(name)
            used = true
          }
          if (used) filled.push('seller names')
          return next
        })
      }
      blank(legalDescription, f.legal_description, setLegalDescription, 'legal description')
      blank(pin, f.pin, setPin, 'PIN')
      if (!frontage.trim() && f.frontage) {
        setFrontage(String(f.frontage))
        if (f.frontage_unit === 'metres' || f.frontage_unit === 'meters') setFrontageUnit('metres')
        filled.push('frontage')
      }
      if (!depth.trim() && f.depth) {
        setDepth(String(f.depth))
        if (f.depth_unit === 'metres' || f.depth_unit === 'meters') setDepthUnit('metres')
        filled.push('depth')
      }
      if (!frontageSide && f.street_side) {
        const s = String(f.street_side).trim()
        setFrontageSide(s.charAt(0).toUpperCase() + s.slice(1).toLowerCase())
        filled.push('fronting side')
      }
      blank(chattelsText, f.chattels_inclusions, setChattelsText, 'inclusions')
      blank(exclusionsText, f.exclusions, setExclusionsText, 'exclusions')
      blank(listingBrokerage, f.listing_brokerage, setListingBrokerage, 'listing brokerage')
      blank(listingAgent, f.listing_agent, setListingAgent, 'listing agent')
      blank(listingPhone, f.listing_phone, setListingPhone, 'listing phone')
      blank(listingEmail, f.listing_email, setListingEmail, 'listing email')
      setSheetUploaded(true)
      setSheetNote(
        filled.length
          ? `From the sheet, filled: ${filled.join(', ')}. Everything already entered was left untouched.`
          : 'Read the sheet — everything on it was already filled in, so nothing changed.'
      )
    } catch {
      setSheetNote("Couldn't read that sheet — try again.")
    } finally {
      setSheetBusy(false)
    }
  }

  const toggleClause = (code: string) => {
    setSelectedClauses((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    )
  }

  const setBlank = (code: string, token: string, value: string) => {
    setBlankValues((prev) => ({
      ...prev,
      [code]: { ...(prev[code] || {}), [token]: value },
    }))
  }

  const setBlankAt = (code: string, idx: number, value: string) => {
    setBlankArrays((prev) => {
      const arr = [...(prev[code] || [])]
      arr[idx] = value
      return { ...prev, [code]: arr }
    })
  }

  // --- package plumbing -------------------------------------------------
  const joinDate = (d: any): string => {
    if (!d || !d.year || !d.month) return ''
    const mi = MONTHS.indexOf(d.month) + 1
    if (!mi) return ''
    return `20${d.year}-${String(mi).padStart(2, '0')}-${String(d.day || '').padStart(2, '0')}`
  }

  const splitMeasure = (raw: any, setter: (v: string) => void, unitSetter: (v: string) => void) => {
    const m = String(raw).match(/^([\d.]+)\s*(.*)$/)
    if (m) {
      setter(m[1])
      if (m[2]) unitSetter(m[2])
    } else setter(String(raw))
  }

  const hydrate = (deal: any) => {
    if (!deal) return
    if (deal.package_preset) {
      setPkgPreset(deal.package_preset)
      // A seller package is the listing paperwork — land on that tab
      // instead of the (empty) offer tab.
      if (deal.package_preset === 'seller') setTab('listing')
    }
    const p = deal.property || {}
    if (Array.isArray(deal.buyers)) setBuyers([...deal.buyers, '', '', '', ''].slice(0, 4))
    if (Array.isArray(deal.sellers)) setSellers([...deal.sellers, '', '', '', ''].slice(0, 4))
    if (p.address) setAddress(p.address)
    if (p.city) setCity(p.city)
    if (p.municipality) setMunicipality(p.municipality)
    if (p.municipality_type) setMunicipalityType(p.municipality_type)
    if (p.legal_description) setLegalDescription(p.legal_description)
    if (p.pin) setPin(String(p.pin))
    if (p.frontage) splitMeasure(p.frontage, setFrontage, setFrontageUnit)
    if (p.depth) splitMeasure(p.depth, setDepth, setDepthUnit)
    if (p.frontage_side) setFrontageSide(p.frontage_side)
    if (p.frontage_street) setFrontageStreet(p.frontage_street)
    if (p.mls) setMlsNum(p.mls)
    if (deal.property_type === 'condo' || deal.property_type === 'coop' || deal.property_type === 'freehold') setPropertyType(deal.property_type)
    const cd = deal.condo || {}
    if (cd.unit_type) setCdUnitType(cd.unit_type)
    if (cd.unit_no ?? cd.unit_number) setCdUnitNo(String(cd.unit_no ?? cd.unit_number))
    if (cd.corporation_name) setCdCorp(cd.corporation_name)
    if (cd.plan_no) setCdPlan(cd.plan_no)
    if (cd.level_no) setCdLevel(String(cd.level_no))
    if (cd.building_no) setCdBuilding(cd.building_no)
    if (cd.parking_no) setCdParkingNo(cd.parking_no)
    if (cd.parking_level) setCdParkingLevel(cd.parking_level)
    if (cd.locker_no) setCdLockerNo(cd.locker_no)
    if (cd.locker_level) setCdLockerLevel(cd.locker_level)
    if (cd.common_expenses) setCdCommonExpenses(String(cd.common_expenses))
    if (cd.common_includes) setCdCommonIncludes(cd.common_includes)
    if (cd.parking_assigned) setCdParkingAssigned(cd.parking_assigned)
    if (cd.parking_cost) setCdParkingCost(cd.parking_cost)
    if (cd.property_manager_name) setCdPmName(cd.property_manager_name)
    if (cd.property_manager_address) setCdPmAddress(cd.property_manager_address)
    if (cd.property_manager_phone) setCdPmPhone(cd.property_manager_phone)
    if (cd.property_manager_fax) setCdPmFax(cd.property_manager_fax)
    const cp = deal.cooperative || {}
    if (cp.unit) setCpUnit(cp.unit)
    if (cp.shares) setCpShares(String(cp.shares))
    if (cp.corporation_name) setCpCorp(cp.corporation_name)
    if (cp.parking_no) setCpParkingNo(cp.parking_no)
    if (cp.parking_level) setCpParkingLevel(cp.parking_level)
    if (cp.locker_no) setCpLockerNo(cp.locker_no)
    if (cp.locker_level) setCpLockerLevel(cp.locker_level)
    if (cp.maintenance_expenses) setCpMaintExpenses(String(cp.maintenance_expenses))
    if (cp.maintenance_includes) setCpMaintIncludes(cp.maintenance_includes)
    if (cp.parking_assigned) setCpParkingAssigned(cp.parking_assigned)
    if (cp.parking_cost) setCpParkingCost(cp.parking_cost)
    if (cp.approval_date) setCpApprovalDate(joinDate(cp.approval_date))
    if (cp.property_manager) setCpPm(cp.property_manager)
    if (deal.agreement_date) setAgreementDate(joinDate(deal.agreement_date))
    if (deal.price) setPrice(String(deal.price))
    if (deal.deposit) setDeposit(String(deal.deposit))
    if (deal.deposit_due) {
      if (deal.deposit_due === 'upon_acceptance') setDepositDueKind('upon_acceptance')
      else {
        setDepositDueKind('specific')
        setDepositDueText(String(deal.deposit_due))
      }
    }
    if (deal.deposit_holder) setDepositHolder(deal.deposit_holder)
    if (deal.irrevocable) {
      if (deal.irrevocable.by) setIrrevocableBy(deal.irrevocable.by)
      if (deal.irrevocable.time) setIrrevocableTime(deal.irrevocable.time)
      if (deal.irrevocable.date) setIrrevocableDate(joinDate(deal.irrevocable.date))
    }
    if (deal.completion_date) setCompletionDate(joinDate(deal.completion_date))
    if (deal.title_search_date) setTitleSearchDate(joinDate(deal.title_search_date))
    if (deal.hst) setHst(deal.hst)
    if (Array.isArray(deal.chattels)) setChattelsText(deal.chattels.join('\n'))
    if (Array.isArray(deal.exclusions)) setExclusionsText(deal.exclusions.join('\n'))
    if (Array.isArray(deal.rental_items))
      setRentals(
        deal.rental_items.map((r: any) => ({
          kind: r.desc === 'Hot water tank' ? 'hot_water_tank' : r.desc ? 'other' : '',
          desc: r.desc || '',
          monthly: String(r.monthly ?? ''),
        }))
      )
    const lb = deal.listing_brokerage || {}
    if (lb.brokerage) setListingBrokerage(lb.brokerage)
    if (lb.agent) setListingAgent(lb.agent)
    if (lb.phone) setListingPhone(lb.phone)
    if (lb.email) setListingEmail(lb.email)
    const sb = deal.selling_brokerage || {}
    if (sb.brokerage) setSellingBrokerage(sb.brokerage)
    if (sb.agent) setSellingAgent(sb.agent)
    if (sb.phone) setSellingPhone(sb.phone)
    if (sb.email) setSellingEmail(sb.email)
    const sub = deal.submitted || {}
    if (sub.via) setSubmittedVia(sub.via)
    if (sub.time) setSubmittedTime(sub.time)
    if (sub.date) setSubmittedDate(joinDate(sub.date))
    if (deal.inspector_name) setInspectorName(deal.inspector_name)
    if (deal.inspection_deadline) setInspectionDeadline(deal.inspection_deadline)
    const ct = deal.condition_terms || {}
    if (ct.financing) {
      if (ct.financing.days) setFinDays(String(ct.financing.days))
      if (ct.financing.time) setFinTime(ct.financing.time)
    }
    if (ct.inspection) {
      if (ct.inspection.days) setInspDays(String(ct.inspection.days))
      if (ct.inspection.time) setInspTime(ct.inspection.time)
    }
    if (deal.schedule) setSchedules(deal.schedule)
    if (deal.listing_sheet) setSheetUploaded(true)
    const bl = deal.buyer_lawyer || {}
    if (bl.name) setLawyerName(bl.name)
    if (bl.firm) setLawyerFirm(bl.firm)
    if (bl.address) {
      // buildDeal folds the firm into the address; unfold it here so
      // re-saving does not duplicate the firm on every cycle.
      let addr = String(bl.address)
      if (bl.firm && addr === bl.firm) {
        addr = ''
      } else if (bl.firm && addr.startsWith(bl.firm + ', ')) {
        addr = addr.slice(bl.firm.length + 2)
      }
      setLawyerAddress(addr)
    }
    if (bl.email) setLawyerEmail(bl.email)
    if (bl.phone) setLawyerPhone(bl.phone)
    if (bl.fax) setLawyerFax(bl.fax)
    const sl = deal.seller_lawyer || {}
    if (sl.name) setSellerLawyerName(sl.name)
    if (sl.firm) setSellerLawyerFirm(sl.firm)
    if (sl.address) {
      let addr = String(sl.address)
      if (sl.firm && addr === sl.firm) {
        addr = ''
      } else if (sl.firm && addr.startsWith(sl.firm + ', ')) {
        addr = addr.slice(sl.firm.length + 2)
      }
      setSellerLawyerAddress(addr)
    }
    if (sl.email) setSellerLawyerEmail(sl.email)
    if (sl.phone) setSellerLawyerPhone(sl.phone)
    if (sl.fax) setSellerLawyerFax(sl.fax)
    if (deal.coop) {
      if (deal.coop.share) setCoopShare(deal.coop.share)
      if (deal.coop.basis) setCoopBasis(deal.coop.basis)
      if (deal.coop.representation) setCoopRepresentation(deal.coop.representation)
      if (deal.coop.pay_basis) setCoopPayBasis(deal.coop.pay_basis)
      if (deal.coop.pay_text) setCoopPayText(deal.coop.pay_text)
    }
    if (Array.isArray(deal.clause_codes)) setSelectedClauses(deal.clause_codes)
    if (Array.isArray(deal.standard_codes)) setStdCodes(deal.standard_codes.map(String))
    if (deal.clause_blanks) {
      const bv: Record<string, Record<string, string>> = {}
      const ba: Record<string, string[]> = {}
      for (const [code, entry] of Object.entries<any>(deal.clause_blanks)) {
        const { ____, ...rest } = entry || {}
        bv[code] = rest as Record<string, string>
        if (Array.isArray(____)) ba[code] = ____ as string[]
      }
      setBlankValues(bv)
      setBlankArrays(ba)
    }
    if (deal.client) setPkgClient(deal.client)
    const ful = deal.fulfillment || {}
    if (Array.isArray(ful.conditions)) setFulConditions(ful.conditions.map(String))
    if (ful.extra_text) setFulExtra(ful.extra_text)
    if (ful.dated?.place) setFulPlace(ful.dated.place)
    if (ful.dated?.date) setFulDate(joinDate(ful.dated.date))
    const wav = deal.waiver || {}
    if (Array.isArray(wav.conditions)) setWavConditions(wav.conditions.map(String))
    if (wav.extra_text) setWavExtra(wav.extra_text)
    if (wav.dated?.place) setWavPlace(wav.dated.place)
    if (wav.dated?.date) setWavDate(joinDate(wav.dated.date))
    const amd = deal.amendment || {}
    if (amd.delete_text) setAmdDelete(amd.delete_text)
    if (amd.insert_text) setAmdInsert(amd.insert_text)
    if (amd.irrevocable?.by) setAmdBy(amd.irrevocable.by)
    if (amd.irrevocable?.time) setAmdTime(amd.irrevocable.time)
    if (amd.irrevocable?.date) setAmdDate(joinDate(amd.irrevocable.date))
    const dsc = deal.disclosure || {}
    if (dsc.registrant) setDscRegistrant(dsc.registrant)
    if (dsc.designation) setDscDesignation(dsc.designation)
    if (dsc.brokerage) setDscBrokerage(dsc.brokerage)
    if (dsc.explanation) setDscExplanation(dsc.explanation)
    if (dsc.facts) setDscFacts(dsc.facts)
    const rp = deal.rep || {}
    if (rp.kind) setRepKind(rp.kind)
    const rpClients = Array.isArray(rp.clients) ? rp.clients : []
    if (rpClients[0]) setRepClient1(rpClients[0])
    else if (Array.isArray(deal.buyers) && deal.buyers[0]) setRepClient1(deal.buyers[0])
    if (rpClients[1]) setRepClient2(rpClients[1])
    else if (Array.isArray(deal.buyers) && deal.buyers[1]) setRepClient2(deal.buyers[1])
    if (rp.client_address) setRepClientAddress(rp.client_address)
    if (rp.client_municipality) setRepMunicipality(rp.client_municipality)
    if (rp.client_postal) setRepPostal(rp.client_postal)
    if (rp.brokerage_address) setRepBrokerageAddress(rp.brokerage_address)
    if (rp.brokerage_address2) setRepBrokerageAddress2(rp.brokerage_address2)
    if (rp.brokerage_phone) setRepBrokeragePhone(rp.brokerage_phone)
    const rpReps = Array.isArray(rp.designated_reps) ? rp.designated_reps : []
    if (rpReps[0]) setRepRep1(rpReps[0])
    if (rpReps[1]) setRepRep2(rpReps[1])
    if (rp.term_start?.date || rp.term_start?.day) {
      const j = joinDate(rp.term_start.date || rp.term_start)
      if (j) setRepStartDate(j)
    }
    if (rp.term_start?.time) setRepStartTime(rp.term_start.time)
    if (rp.term_end?.date || rp.term_end?.day) {
      const j = joinDate(rp.term_end.date || rp.term_end)
      if (j) setRepEndDate(j)
    }
    if (rp.property_type_use) setRepPropType(rp.property_type_use)
    if (rp.geographic_location) setRepGeo(rp.geographic_location)
    if (rp.commission_purchase_pct) setRepCommPct(rp.commission_purchase_pct)
    if (rp.commission_purchase_other) setRepCommOther(rp.commission_purchase_other)
    if (rp.commission_lease) setRepCommLease(rp.commission_lease)
    if (rp.holdover_days) setRepHoldover(rp.holdover_days)
    if (rp.schedule_a_text) setRepSchedA(rp.schedule_a_text)
    const li = deal.listing || {}
    if (li.kind) setLstKind(li.kind)
    const liClients = Array.isArray(li.clients) ? li.clients : []
    if (liClients[0]) setLstClient1(liClients[0])
    else if (Array.isArray(deal.sellers) && deal.sellers[0]) setLstClient1(deal.sellers[0])
    if (liClients[1]) setLstClient2(liClients[1])
    else if (Array.isArray(deal.sellers) && deal.sellers[1]) setLstClient2(deal.sellers[1])
    if (li.property_address) setLstProperty(li.property_address)
    else if (deal.property?.address) {
      setLstProperty([deal.property.address, deal.property.city].filter(Boolean).join(', '))
    }
    const liReps = Array.isArray(li.designated_reps) ? li.designated_reps : []
    if (liReps[0]) setLstRep1(liReps[0])
    if (liReps[1]) setLstRep2(liReps[1])
    if (li.brokerage_address) setLstBrokerageAddress(li.brokerage_address)
    if (li.brokerage_phone) setLstBrokeragePhone(li.brokerage_phone)
    if (li.term_start?.day) {
      const j = joinDate(li.term_start)
      if (j) setLstStartDate(j)
    }
    if (li.term_start?.time) setLstStartTime(li.term_start.time)
    if (li.term_end?.day) {
      const j = joinDate(li.term_end)
      if (j) setLstEndDate(j)
    }
    if (li.price) setLstPrice(li.price)
    if (li.price_words) setLstPriceWords(li.price_words)
    if (li.commission_total_pct) setLstTotalPct(li.commission_total_pct)
    if (li.commission_total_other) setLstTotalOther(li.commission_total_other)
    if (li.commission_total) setLstTotalText(li.commission_total)
    if (li.commission_coop_pct) setLstCoopPct(li.commission_coop_pct)
    if (li.commission_coop_other) setLstCoopOther(li.commission_coop_other)
    if (li.commission_coop) setLstCoopText(li.commission_coop)
    if (li.commission_purchase_pct) setLstPurchPct(li.commission_purchase_pct)
    if (li.commission_purchase_other) setLstPurchOther(li.commission_purchase_other)
    if (li.holdover_days) setLstHoldover(li.holdover_days)
    if (li.schedule_a_text) setLstSchedA(li.schedule_a_text)
    const rm = deal.removal || {}
    if (rm.deadline_time) setRemTime(rm.deadline_time)
    if (rm.deadline_date?.day) {
      const j = joinDate(rm.deadline_date)
      if (j) setRemDate(j)
    }
    if (rm.conditions_text) setRemConditions(rm.conditions_text)
    const rl = deal.release || {}
    if (rl.deposit_amount) setRelDeposit(rl.deposit_amount)
    else if (deal.deposit) setRelDeposit(String(deal.deposit))
    if (rl.deposit_words) setRelDepositWords(rl.deposit_words)
    if (rl.payable_to_1) setRelPayable1(rl.payable_to_1)
    if (rl.payable_to_2) setRelPayable2(rl.payable_to_2)
    if (rl.brokerage_listing) setRelBrokListing(rl.brokerage_listing)
    else if (deal.listing_brokerage?.brokerage) setRelBrokListing(deal.listing_brokerage.brokerage)
    if (rl.brokerage_coop) setRelBrokCoop(rl.brokerage_coop)
    else if (deal.selling_brokerage?.brokerage) setRelBrokCoop(deal.selling_brokerage.brokerage)
    if (rl.irrev_by) setRelIrrevBy(rl.irrev_by)
    else if (deal.irrevocable?.by) setRelIrrevBy(deal.irrevocable.by)
    if (rl.irrev_time) setRelIrrevTime(rl.irrev_time)
    else if (deal.irrevocable?.time) setRelIrrevTime(deal.irrevocable.time)
    const rlDate = rl.irrev_date?.day ? rl.irrev_date : deal.irrevocable?.date
    if (rlDate?.day) {
      const j = joinDate(rlDate)
      if (j) setRelIrrevDate(j)
    }
    const cs = deal.consent || {}
    if (cs.kind) setCstKind(cs.kind)
    if (cs.party_name) setCstParty(cs.party_name)
    if (cs.brokerage_name) setCstBrokerage(cs.brokerage_name)
    if (cs.property_address) setCstProperty(cs.property_address)
    if (cs.comments) setCstComments(cs.comments)
    const la = deal.listing_admin || {}
    if (la.kind) setAdmKind(la.kind)
    if (la.action) setAdmAction(la.action)
    if (la.party_name) setAdmParty(la.party_name)
    else if (liClients[0]) setAdmParty(liClients.filter(Boolean).join(' and '))
    if (la.brokerage_name) setAdmBrokerage(la.brokerage_name)
    if (la.property_address) setAdmProperty(la.property_address)
    else if (li.property_address) setAdmProperty(li.property_address)
    if (la.mls_numbers) setAdmMls(la.mls_numbers)
    if (la.lbr_id) setAdmLbr(la.lbr_id)
    if (la.interboard_mls_number) setAdmInterboard(la.interboard_mls_number)
    if (la.board) setAdmBoard(la.board)
    if (la.listing_expiry_date) setAdmListingExpiry(la.listing_expiry_date)
    if (la.agreement_expiry_date) setAdmAgreementExpiry(la.agreement_expiry_date)
    if (la.current_price) setAdmCurrentPrice(la.current_price)
    if (la.new_price) setAdmNewPrice(la.new_price)
    if (la.current_expiry) setAdmCurrentExpiry(la.current_expiry)
    if (la.new_expiry) setAdmNewExpiry(la.new_expiry)
    if (la.amendment_a) setAdmAmendA(la.amendment_a)
    if (la.amendment_b) setAdmAmendB(la.amendment_b)
    if (la.suspension_from) setAdmSuspFrom(la.suspension_from)
    if (la.suspension_until) setAdmSuspUntil(la.suspension_until)
    if (la.reasons) setAdmReasons(la.reasons)
    setSynInfo(deal.syngrafii || null)
    setSynSends(
      Array.isArray(deal.syngrafii_sends)
        ? deal.syngrafii_sends
        : deal.syngrafii
          ? [deal.syngrafii]
          : []
    )
  }

  const pkgAct = async (body: any) => {
    const res = await fetch('/api/offers/packages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    if (!data.ok) throw new Error(data.error || 'Action failed')
    return data
  }

  // Create / Link to Deal (Tim, 2026-10-22): the package suggests an
  // existing deal for this property/client first; creating is the
  // fallback. Once linked, the deal page mirrors this package's
  // documents automatically.
  const loadDealLink = async () => {
    try {
      const data = await pkgAct({ action: 'deal_suggestions', id: packageId })
      setDealLinked(data.linked || null)
      setDealSuggestions(data.suggestions || [])
      setDealPrefill(data.prefill || null)
      if (data.prefill?.deal_type) setDealTypeSel(data.prefill.deal_type)
    } catch {
      /* deal linking is an extra — never block the workspace */
    }
  }

  const linkDeal = async (dealId: string) => {
    setDealBusy(true)
    setDealNote('')
    try {
      await pkgAct({ action: 'link_deal', id: packageId, deal_id: dealId })
      setDealPanel(false)
      await loadDealLink()
      setDealNote('Linked — this package’s documents now show on the deal.')
    } catch (e: any) {
      setDealNote(e.message)
    } finally {
      setDealBusy(false)
    }
  }

  const unlinkDeal = async () => {
    setDealBusy(true)
    setDealNote('')
    try {
      await pkgAct({ action: 'unlink_deal', id: packageId })
      setDealLinked(null)
      setDealNote('Unlinked from the deal.')
    } catch (e: any) {
      setDealNote(e.message)
    } finally {
      setDealBusy(false)
    }
  }

  const createDeal = async () => {
    setDealBusy(true)
    setDealNote('')
    try {
      const data = await pkgAct({ action: 'create_deal', id: packageId, deal_type: dealTypeSel })
      setDealLinked(data.linked || null)
      setDealPanel(false)
      setDealNote('Deal created from this offer and linked — its documents now show on the deal.')
    } catch (e: any) {
      setDealNote(e.message)
      // If a deal already exists for the property, surface it as a
      // suggestion so it can be linked instead.
      void loadDealLink()
    } finally {
      setDealBusy(false)
    }
  }

  const refreshPkg = async () => {
    try {
      const res = await fetch(`/api/offers/packages?id=${packageId}`)
      const data = await res.json()
      if (data.ok && data.package) {
        setPkgDocs(Array.isArray(data.package.documents) ? data.package.documents : [])
        setPkgStatus(data.package.status || 'draft')
        setSynInfo(data.package.deal?.syngrafii || null)
        setSynSends(
          Array.isArray(data.package.deal?.syngrafii_sends)
            ? data.package.deal.syngrafii_sends
            : data.package.deal?.syngrafii
              ? [data.package.deal.syngrafii]
              : []
        )
      }
    } catch {
      /* leave as-is */
    }
  }

  useEffect(() => {
    if (!packageId) return
    ;(async () => {
      try {
        const res = await fetch(`/api/offers/packages?id=${packageId}`)
        const data = await res.json()
        if (data.ok && data.package) {
          setPkgStatus(data.package.status || 'draft')
          setPkgDocs(Array.isArray(data.package.documents) ? data.package.documents : [])
          hydrate(data.package.deal)
          void loadDealLink()
        }
      } catch {
        /* a fresh package simply starts blank */
      }
      setPkgLoaded(true)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packageId])

  // Lawyer directory (shared across packages) — pick a lawyer the
  // team's clients have used before, or add a new one and it's kept.
  useEffect(() => {
    fetch('/api/offers/packages?lawyers=1')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) setLawyers(d.lawyers || [])
      })
      .catch(() => {})
  }, [])

  const pickLawyer = (idx: string) => {
    const lw = lawyers[Number(idx)]
    if (!lw) return
    setLawyerName(lw.name || '')
    setLawyerFirm(lw.firm || '')
    setLawyerAddress(lw.address || '')
    setLawyerEmail(lw.email || '')
    setLawyerPhone(lw.phone || '')
    setLawyerFax(lw.fax || '')
  }

  const addLawyer = async () => {
    if (!nlName.trim()) return
    try {
      const data = await pkgAct({
        action: 'add_lawyer',
        lawyer: { name: nlName, firm: nlFirm, email: nlEmail, phone: nlPhone },
      })
      setLawyers(data.lawyers || [])
      setLawyerName(nlName.trim())
      setLawyerFirm(nlFirm.trim())
      setLawyerEmail(nlEmail.trim())
      setLawyerPhone(nlPhone.trim())
      setLawyerAddress('')
      setLawyerFax('')
      setShowAddLawyer(false)
      setNlName('')
      setNlFirm('')
      setNlEmail('')
      setNlPhone('')
    } catch {
      /* the directory is a convenience — the typed details still save with this package */
    }
  }

  const onSchedBUpload = async (file: File | null) => {
    if (!file || !packageId) return
    try {
      const fd = new FormData()
      fd.append('id', packageId)
      fd.append('doc_form', 'schedule_b')
      fd.append('file', file)
      const res = await fetch('/api/offers/packages', { method: 'POST', body: fd })
      const data = await res.json()
      if (data.ok) {
        setActionNote('Schedule B added to this package.')
        if (!schedules.trim()) setSchedules('B')
        refreshPkg()
      } else {
        setGenError(data.error || "Couldn't add the Schedule B.")
      }
    } catch {
      setGenError("Couldn't add the Schedule B — check the connection and try again.")
    }
  }

  const onFillSchedB = async () => {
    if (!packageId) return
    setSchedBFillBusy(true)
    setSchedBFillNote('')
    try {
      // Make sure the latest names/address are saved before filling.
      await pkgAct({ action: 'update_deal', id: packageId, deal: buildDeal().deal })
      const res = await fetch('/api/offers/schedule-b-fill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package_id: packageId }),
      })
      const data = await res.json()
      if (!data.ok) throw new Error(data.error || 'Fill failed')
      await refreshPkg()
      const placed = (data.placed || [])
        .map((k: string) =>
          k === 'buyers'
            ? 'buyer names'
            : k === 'sellers'
              ? 'seller names'
              : k === 'date'
                ? 'the agreement date'
                : 'the property'
        )
        .join(', ')
      const missed =
        Array.isArray(data.missing) && data.missing.length
          ? ` Couldn't place: ${data.missing.join(', ')} — check the filled copy.`
          : ''
      setSchedBFillNote(`Added "Schedule B (names filled).pdf" to the package — filled ${placed}.${missed}`)
    } catch (e: any) {
      setSchedBFillNote(e.message)
    } finally {
      setSchedBFillBusy(false)
    }
  }

  const onPkgAddFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const fd = new FormData()
      fd.append('id', packageId)
      fd.append('file', file)
      const res = await fetch('/api/offers/packages', { method: 'POST', body: fd })
      const data = await res.json()
      if (!data.ok) throw new Error(data.error || 'Upload failed')
      setPkgDocs(data.documents || [])
      setActionNote(`Added ${file.name} to this package.`)
    } catch (err: any) {
      setActionNote(err.message)
    }
  }

  const buildDeal = () => {
    const clauseBlanks: Record<string, Record<string, string | string[]>> = {}
    for (const code of selectedClauses) {
      const entry: Record<string, string | string[]> = { ...(blankValues[code] || {}) }
      if (blankArrays[code]) entry['____'] = blankArrays[code]
      clauseBlanks[code] = entry
    }
    return {
      deal: {
        buyers: buyers.map((s) => s.trim()).filter(Boolean),
        sellers: sellers.map((s) => s.trim()).filter(Boolean),
        property: {
          address,
          city,
          municipality: municipality || undefined,
          municipality_type: municipalityType || undefined,
          legal_description: legalDescription,
          pin: pin || undefined,
          frontage: frontage ? `${frontage} ${frontageUnit}` : undefined,
          depth: depth ? `${depth} ${depthUnit}` : undefined,
          frontage_side: frontageSide || undefined,
          frontage_street: frontageStreet || undefined,
          mls: mlsNum || undefined,
        },
        agreement_date: splitDate(agreementDate),
        price: Number(price),
        deposit: Number(deposit),
        deposit_due: depositDueKind === 'upon_acceptance' ? 'upon_acceptance' : depositDueText,
        deposit_holder: depositHolder,
        irrevocable: {
          by: irrevocableBy,
          time: irrevocableTime,
          date: splitDate(irrevocableDate),
        },
        completion_date: splitDate(completionDate),
        title_search_date: splitDate(titleSearchDate),
        hst,
        property_type: propertyType,
        condo:
          propertyType === 'condo'
            ? {
                unit_type: cdUnitType || undefined,
                unit_no: cdUnitNo || undefined,
                corporation_name: cdCorp || undefined,
                plan_no: cdPlan || undefined,
                unit_number: cdUnitNo || undefined,
                level_no: cdLevel || undefined,
                building_no: cdBuilding || undefined,
                parking_no: cdParkingNo || undefined,
                parking_level: cdParkingLevel || undefined,
                locker_no: cdLockerNo || undefined,
                locker_level: cdLockerLevel || undefined,
                common_expenses: cdCommonExpenses ? Number(cdCommonExpenses) : undefined,
                common_includes: cdCommonIncludes || undefined,
                parking_assigned: cdParkingAssigned || undefined,
                parking_cost: cdParkingCost || undefined,
                property_manager_name: cdPmName || undefined,
                property_manager_address: cdPmAddress || undefined,
                property_manager_phone: cdPmPhone || undefined,
                property_manager_fax: cdPmFax || undefined,
              }
            : undefined,
        cooperative:
          propertyType === 'coop'
            ? {
                unit: cpUnit || undefined,
                shares: cpShares || undefined,
                corporation_name: cpCorp || undefined,
                parking_no: cpParkingNo || undefined,
                parking_level: cpParkingLevel || undefined,
                locker_no: cpLockerNo || undefined,
                locker_level: cpLockerLevel || undefined,
                maintenance_expenses: cpMaintExpenses ? Number(cpMaintExpenses) : undefined,
                maintenance_includes: cpMaintIncludes || undefined,
                parking_assigned: cpParkingAssigned || undefined,
                parking_cost: cpParkingCost || undefined,
                approval_date: cpApprovalDate ? splitDate(cpApprovalDate) : undefined,
                property_manager: cpPm || undefined,
              }
            : undefined,
        schedule: schedules || undefined,
        chattels: lines(chattelsText),
        exclusions: lines(exclusionsText),
        rental_items: rentals
          .map((r) => ({
            desc: r.kind === 'hot_water_tank' ? 'Hot water tank' : r.desc,
            monthly: r.monthly,
          }))
          .filter((r) => r.desc.trim())
          .map((r) => ({ desc: r.desc.trim(), monthly: Number(r.monthly) || 0 })),
        listing_brokerage: {
          brokerage: listingBrokerage,
          agent: listingAgent || undefined,
          phone: listingPhone || undefined,
          email: listingEmail || undefined,
        },
        selling_brokerage: {
          brokerage: sellingBrokerage,
          agent: sellingAgent || undefined,
          phone: sellingPhone || undefined,
          email: sellingEmail || undefined,
        },
        submitted: {
          via: submittedVia,
          time: submittedTime,
          date: splitDate(submittedDate),
        },
        coop: {
          share: coopShare,
          basis: coopBasis,
          representation: coopRepresentation,
          pay_basis: coopPayBasis,
          pay_text: coopPayText || undefined,
        },
        fulfillment: {
          conditions: fulConditions,
          extra_text: fulExtra || undefined,
          dated: { place: fulPlace || undefined, date: splitDate(fulDate) },
        },
        waiver: {
          conditions: wavConditions,
          extra_text: wavExtra || undefined,
          dated: { place: wavPlace || undefined, date: splitDate(wavDate) },
        },
        amendment: {
          delete_text: amdDelete || undefined,
          insert_text: amdInsert || undefined,
          irrevocable: { by: amdBy, time: amdTime || undefined, date: splitDate(amdDate) },
        },
        disclosure: {
          registrant: dscRegistrant || undefined,
          designation: dscDesignation,
          brokerage: dscBrokerage || undefined,
          explanation: dscExplanation || undefined,
          facts: dscFacts || undefined,
        },
        rep: {
          kind: repKind,
          clients: [repClient1, repClient2].map((s) => s.trim()).filter(Boolean),
          client_address: repClientAddress || undefined,
          client_municipality: repMunicipality || undefined,
          client_postal: repPostal || undefined,
          brokerage_address: repBrokerageAddress || undefined,
          brokerage_address2: repBrokerageAddress2 || undefined,
          brokerage_phone: repBrokeragePhone || undefined,
          designated_reps: [repRep1, repRep2].map((s) => s.trim()).filter(Boolean),
          term_start: { ...splitDate(repStartDate), time: repStartTime || undefined },
          term_end: splitDate(repEndDate),
          property_type_use: repPropType || undefined,
          geographic_location: repGeo || undefined,
          commission_purchase_pct: repCommPct || undefined,
          commission_purchase_other: repCommOther || undefined,
          commission_lease: repCommLease || undefined,
          holdover_days: repHoldover || undefined,
          schedule_a_text: repSchedA || undefined,
        },
        listing: {
          kind: lstKind,
          clients: [lstClient1, lstClient2].map((s) => s.trim()).filter(Boolean),
          property_address: lstProperty || undefined,
          designated_reps: [lstRep1, lstRep2].map((s) => s.trim()).filter(Boolean),
          brokerage_address: lstBrokerageAddress || undefined,
          brokerage_phone: lstBrokeragePhone || undefined,
          term_start: { ...splitDate(lstStartDate), time: lstStartTime || undefined },
          term_end: splitDate(lstEndDate),
          price: lstPrice || undefined,
          price_words: lstPriceWords || undefined,
          commission_total_pct: lstTotalPct || undefined,
          commission_total_other: lstTotalOther || undefined,
          commission_total: lstTotalText || undefined,
          commission_coop_pct: lstCoopPct || undefined,
          commission_coop_other: lstCoopOther || undefined,
          commission_coop: lstCoopText || undefined,
          commission_purchase_pct: lstPurchPct || undefined,
          commission_purchase_other: lstPurchOther || undefined,
          holdover_days: lstHoldover || undefined,
          schedule_a_text: lstSchedA || undefined,
        },
        removal: {
          deadline_time: remTime || undefined,
          deadline_date: splitDate(remDate),
          conditions_text: remConditions || undefined,
        },
        release: {
          deposit_amount: relDeposit || undefined,
          deposit_words: relDepositWords || undefined,
          payable_to_1: relPayable1 || undefined,
          payable_to_2: relPayable2 || undefined,
          brokerage_listing: relBrokListing || undefined,
          brokerage_coop: relBrokCoop || undefined,
          irrev_by: relIrrevBy || undefined,
          irrev_time: relIrrevTime || undefined,
          irrev_date: splitDate(relIrrevDate),
        },
        consent: {
          kind: cstKind,
          party_name: cstParty || undefined,
          brokerage_name: cstBrokerage || undefined,
          property_address: cstProperty || undefined,
          comments: cstComments || undefined,
        },
        listing_admin: {
          kind: admKind,
          action: admAction,
          party_name: admParty || undefined,
          brokerage_name: admBrokerage || undefined,
          property_address: admProperty || undefined,
          mls_numbers: admMls || undefined,
          lbr_id: admLbr || undefined,
          interboard_mls_number: admInterboard || undefined,
          board: admBoard || undefined,
          listing_expiry_date: admListingExpiry || undefined,
          agreement_expiry_date: admAgreementExpiry || undefined,
          current_price: admCurrentPrice || undefined,
          new_price: admNewPrice || undefined,
          current_expiry: admCurrentExpiry || undefined,
          new_expiry: admNewExpiry || undefined,
          amendment_a: admAmendA || undefined,
          amendment_b: admAmendB || undefined,
          suspension_from: admSuspFrom || undefined,
          suspension_until: admSuspUntil || undefined,
          reasons: admReasons || undefined,
        },
        client: pkgClient || undefined,
        package_preset: pkgPreset || undefined,
        inspector_name: inspectorName || undefined,
        inspection_deadline: inspectionDeadline || undefined,
        condition_terms: {
          financing: { days: finDays, time: finTime },
          inspection: { days: inspDays, time: inspTime },
        },
        standard_codes: stdCodes,
        listing_sheet: sheetUploaded || undefined,
        buyer_lawyer: lawyerName
          ? {
              name: lawyerName,
              firm: lawyerFirm || undefined,
              address: [lawyerFirm, lawyerAddress].filter(Boolean).join(', ') || undefined,
              email: lawyerEmail || undefined,
              phone: lawyerPhone || undefined,
              fax: lawyerFax || undefined,
            }
          : undefined,
        seller_lawyer: sellerLawyerName
          ? {
              name: sellerLawyerName,
              firm: sellerLawyerFirm || undefined,
              address: [sellerLawyerFirm, sellerLawyerAddress].filter(Boolean).join(', ') || undefined,
              email: sellerLawyerEmail || undefined,
              phone: sellerLawyerPhone || undefined,
              fax: sellerLawyerFax || undefined,
            }
          : undefined,
      },
      forms: ['100', '801'],
      clauseCodes: selectedClauses,
      clauseBlanks,
    }
  }

  const apsForm = propertyType === 'condo' ? '101' : propertyType === 'coop' ? '102' : '100'
  const formForTab = (): string | null =>
    tab === 'offer'
      ? apsForm
      : tab === '801'
        ? '801'
        : tab === 'coop'
          ? '320'
          : tab === 'nof'
            ? '124'
            : tab === 'waiver'
              ? '123'
              : tab === 'amend'
                ? '120'
                : tab === 'disclosure'
                  ? '161'
                  : tab === 'rep'
                    ? repKind
                    : tab === 'listing'
                      ? lstKind
                      : tab === 'remove'
                        ? '121'
                        : tab === 'release'
                          ? '122'
                          : tab === 'consent'
                            ? cstKind
                            : tab === 'lstadmin'
                              ? admFormFor()
                              : null

  const formLabel = (): string =>
    tab === 'offer'
      ? `Form ${apsForm} — the Offer`
      : tab === '801'
        ? 'Form 801 — Offer Summary'
        : tab === 'coop'
          ? 'Form 320 — Confirmation of Co-operation'
          : tab === 'nof'
            ? 'Form 124 — Notice of Fulfillment'
            : tab === 'waiver'
              ? 'Form 123 — Waiver'
              : tab === 'amend'
                ? 'Form 120 — Amendment'
                : tab === 'rep'
                  ? repKind === '372'
                    ? 'Form 372 — Tenant Representation Agreement'
                    : 'Form 371 — Buyer Representation Agreement'
                  : tab === 'listing'
                    ? lstKind === '272'
                      ? 'Form 272 — Landlord Listing Agreement'
                      : 'Form 271 — Seller Listing Agreement'
                    : tab === 'remove'
                      ? 'Form 121 — Notice to Remove Condition(s)'
                      : tab === 'release'
                        ? 'Form 122 — Mutual Release'
                        : tab === 'consent'
                          ? `Form ${cstKind} — Multiple Representation Consent`
                          : tab === 'lstadmin'
                            ? `Form ${admFormFor()} — Listing ${admAction === 'amend' ? 'Amendment' : admAction === 'suspend' ? 'Suspension' : 'Cancellation'}`
                            : 'Form 161 — Disclosure of Interest'

  const surfaceFile = (data: any) => {
    const f = (data.files || [])[0]
    if (!f) return
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))
    const blob = new Blob([bytes], { type: 'application/pdf' })
    const url = URL.createObjectURL(blob)
    setPreviewUrl(url)
    setPreviewName(f.filename)
    setResults([{ filename: f.filename, url }])
  }

  const runGenerate = async (opts: {
    allowPartial?: boolean
    save?: boolean
  }): Promise<any | null> => {
    const form = formForTab()
    if (!form) return null
    setGenerating(true)
    setMissing([])
    setGenError('')
    setActionNote('')
    setPartialNote('')
    if (!opts.save) {
      setResults([])
      setPreviewUrl('')
    }
    try {
      const payload: any = {
        ...buildDeal(),
        forms: [form],
        allow_partial: !!opts.allowPartial,
      }
      if (opts.save) payload.package_id = packageId
      else payload.save_package = false
      const res = await fetch('/api/offers/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!data.ok) {
        if (Array.isArray(data.missing) && data.missing.length) setMissing(data.missing)
        else setGenError(data.error || 'Generation failed.')
        return null
      }
      if (data.partial) {
        setPartialNote(
          `Generated with what you have — still missing: ${(data.missing || []).join('; ')}`
        )
      }
      if (opts.save) {
        await refreshPkg()
        // This form was just generated from the current answers — mark
        // it current, then refresh every other form in the package so
        // no filed PDF is older than the answers (Tim, 2026-11-10).
        if (form) {
          pdfSig.current[form] = sigRef.current
          pdfLastAt.current[form] = Date.now()
        }
        await silentSaveAllPdfs(sigRef.current, true)
        setActionNote(
          data.package_error
            ? `The PDF is ready below, but saving to the package failed: ${data.package_error}`
            : 'Saved to this package — find it under Package Files.'
        )
      }
      return data
    } catch {
      setGenError('Generation failed — please try again.')
      return null
    } finally {
      setGenerating(false)
    }
  }

  const previewForm = async () => {
    const data = await runGenerate({})
    if (data) surfaceFile(data)
  }

  const saveForm = async (allowPartial = false) => {
    const data = await runGenerate({ save: true, allowPartial })
    if (data) surfaceFile(data)
  }

  const previewAnyway = async () => {
    const data = await runGenerate({ allowPartial: true })
    if (data) surfaceFile(data)
  }

  // Autosave — the answers are the package. Any change writes back to
  // the package after a short pause, so leaving mid-offer (or losing
  // the connection) loses nothing. The first signature seen after the
  // package loads is the hydrated state itself and is absorbed, not
  // saved.
  const dealSignature = (() => {
    try {
      const b = buildDeal()
      return JSON.stringify({
        ...b.deal,
        clause_codes: b.clauseCodes,
        clause_blanks: b.clauseBlanks,
      })
    } catch {
      return ''
    }
  })()

  useEffect(() => {
    if (!pkgLoaded || !packageId || !dealSignature) return
    if (!lastSavedSig.current) {
      lastSavedSig.current = dealSignature
      // Forms whose PDF is already in the package count as saved at
      // the hydrated signature — no need to regenerate them untouched.
      const have = new Set(pkgDocs.map((d: any) => String(d.form)))
      for (const f of ['100', '801', '320', '124', '123']) {
        if (have.has(f)) pdfSig.current[f] = dealSignature
      }
      return
    }
    if (dealSignature === lastSavedSig.current) return
    setSaveState('Saving…')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      try {
        const b = buildDeal()
        await pkgAct({
          action: 'update_deal',
          id: packageId,
          deal: {
            ...b.deal,
            clause_codes: b.clauseCodes,
            clause_blanks: b.clauseBlanks,
          },
        })
        lastSavedSig.current = dealSignature
        setSaveState(
          `Autosaved ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })}`
        )
        await silentSaveAllPdfs(dealSignature)
      } catch {
        setSaveState(
          "Autosave couldn't reach the server — your work is still on this screen, and Save to package will store it."
        )
      }
    }, 1500)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealSignature, pkgLoaded, packageId])

  // Silently (re)generate + save a form's PDF into the package when its
  // answers have moved on. Partial drafts are fine — the package marks
  // them as such. Failures are quiet; the next switch/leave retries.
  const silentSavePdf = async (form: string, sig: string, force = false) => {
    if (!packageId || pdfBusy.current) return
    if (pdfSig.current[form] === sig) return
    if (!force && Date.now() - (pdfLastAt.current[form] || 0) < 45000) return
    const b = buildDeal()
    if (!b.deal?.property?.address) return
    pdfBusy.current = true
    try {
      const res = await fetch('/api/offers/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...b, forms: [form], allow_partial: true, package_id: packageId }),
      })
      const data = await res.json()
      if (data.ok) {
        pdfSig.current[form] = sig
        pdfLastAt.current[form] = Date.now()
        await refreshPkg()
        setSaveState(
          `Autosaved ${new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })} · Form ${form} PDF updated in the package`
        )
      }
    } catch {
      /* retried on the next change, tab switch, or page hide */
    }
    pdfBusy.current = false
  }

  // Regenerate EVERY form already in the package from the current
  // answers (Tim, 2026-11-10) — not just the open tab's form. The old
  // behaviour left the other forms' PDFs stale whenever an answer was
  // edited while a different tab was open (e.g. a Form 371 holdover
  // typed on the Offer tab never reached the 371 already filed in the
  // package). Each form still self-skips when its PDF already matches
  // the current signature.
  const silentSaveAllPdfs = async (sig: string, force = false) => {
    const forms = new Set<string>()
    for (const d of pkgDocs) {
      const f = String((d as any).form || '')
      if (f) forms.add(f)
    }
    const cur = formForTab()
    if (cur) forms.add(cur)
    for (const f of Array.from(forms)) {
      await silentSavePdf(f, sig, force)
    }
  }

  sigRef.current = dealSignature
  tabRef.current = tab
  apsFormRef.current = apsForm

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== 'hidden') return
      const t = tabRef.current
      const f =
        t === 'offer' ? apsFormRef.current : t === '801' ? '801' : t === 'coop' ? '320' : t === 'nof' ? '124' : t === 'waiver' ? '123' : t === 'amend' ? '120' : t === 'disclosure' ? '161' : null
      if (f) void silentSavePdf(f, sigRef.current, true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packageId])

  // Live preview of a standard condition clause with the deadline
  // answers applied — the same edit the generator makes.
  const ORDINAL_WORDS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']
  const clausePreview = (code: string, days: string, time: string): string => {
    const std = (LIB.standards || []).find((s: any) => s.code === code)
    if (!std) return ''
    let t = String(std.text || '')
    const d = parseInt(days, 10)
    if (d >= 1 && d <= 10 && d !== 5) {
      t = t.split('fifth banking day').join(`${ORDINAL_WORDS[d]} banking day`)
    }
    if (time && time !== '6:00 p.m.') t = t.split('6:00 p.m.').join(time)
    return t
  }

  const renderBlankInputs = (opt: any) => {
    const blanks: string[] = opt.blanks || []
    if (!blanks.length) return null
    const code: string = opt.code
    const underscoreCount = (opt.text.match(/____/g) || []).length
    const inputs: React.ReactNode[] = []
    for (const token of blanks) {
      if (token === 'INSERT NAME') {
        inputs.push(
          <p key={token} className="text-xs text-gray-500">
            This clause asks for a name — it's filled in on the generated PDF.
          </p>
        )
      } else if (token === 'INSERT DATE') {
        inputs.push(
          <p key={token} className="text-xs text-gray-500">
            This clause asks for a date — it's filled in on the generated PDF.
          </p>
        )
      } else if (token === '____') {
        for (let i = 0; i < underscoreCount; i++) {
          inputs.push(
            <input
              key={`u${i}`}
              className={inputCls}
              placeholder={`Blank ${i + 1} (see clause text)`}
              value={blankArrays[code]?.[i] || ''}
              onChange={(e) => setBlankAt(code, i, e.target.value)}
            />
          )
        }
      } else if (token === '$XXXXXX') {
        inputs.push(
          <input
            key={token}
            className={inputCls}
            placeholder="Amount, e.g. $5,000.00"
            value={blankValues[code]?.['XXXXXX'] || ''}
            onChange={(e) => setBlank(code, 'XXXXXX', e.target.value)}
          />
        )
      } else {
        inputs.push(
          <input
            key={token}
            className={inputCls}
            placeholder={token.charAt(0) + token.slice(1).toLowerCase()}
            value={blankValues[code]?.[token] || ''}
            onChange={(e) => setBlank(code, token, e.target.value)}
          />
        )
      }
    }
    return <div className="mt-2 space-y-2 pl-6">{inputs}</div>
  }

  return (
    <div className="min-h-screen bg-gray-100 p-10 flex justify-center">
      <div className="bg-white w-full max-w-5xl rounded-2xl shadow-lg p-10 space-y-10">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">
              {address || 'Offer package'}
              {city ? <span className="text-gray-500 font-normal">, {city}</span> : null}
            </h1>
            <span className="text-xs text-gray-400 ml-auto">Status</span>
            <select
              className="border rounded-md px-2 py-1.5 text-sm"
              value={pkgStatus}
              onChange={async (e) => {
                const v = e.target.value
                setPkgStatus(v)
                try {
                  await pkgAct({ action: 'set_status', id: packageId, status: v })
                } catch {
                  /* status stays local until the next save */
                }
              }}
            >
              <option value="draft">Draft</option>
              <option value="in_review">Ready for review</option>
              <option value="ready">Ready for Signature</option>
              <option value="out">Out for Signature</option>
              <option value="signed">Signed</option>
              <option value="dead">Dead</option>
            </select>
            <a href="/dashboard/offers" className="text-sm text-blue-700 underline">
              All offers
            </a>
          </div>
          <p className="text-gray-500 mt-1">
            One package, one set of answers — every form below is filled from the same facts.
            Preview a form before you download it or send it for signature.
          </p>
          {pkgClient?.name && (
            <p className="text-sm text-gray-600 mt-1">
              Client: <span className="font-medium">{pkgClient.name}</span>
              {pkgClient.client_file_id
                ? ' — linked to their client file'
                : ''}
            </p>
          )}
          {/* DEAL LINK */}
          <div className="mt-2">
            {dealLinked ? (
              <p className="text-sm text-gray-600">
                Deal:{' '}
                <a
                  href={`/dashboard/deals/${dealLinked.deal_id}`}
                  className="font-medium text-blue-700 underline"
                >
                  {dealLinked.status}
                  {dealLinked.deal_type ? ` · ${dealLinked.deal_type}` : ''}
                  {dealLinked.closing_date ? ` · closes ${dealLinked.closing_date}` : ''}
                </a>{' '}
                — this package’s documents show on the deal automatically.{' '}
                <button
                  onClick={unlinkDeal}
                  disabled={dealBusy}
                  className="text-xs text-gray-500 underline disabled:opacity-50"
                >
                  Unlink
                </button>
              </p>
            ) : (
              <button
                onClick={() => {
                  setDealPanel((v) => !v)
                  void loadDealLink()
                }}
                className="text-sm border px-3 py-1.5 rounded-md hover:bg-gray-100 transition"
              >
                Create / Link to Deal
              </button>
            )}
            {dealNote && <p className="text-xs text-gray-500 mt-1">{dealNote}</p>}
            {dealPanel && !dealLinked && (
              <div className="border rounded-lg p-3 mt-2 bg-gray-50 space-y-3 max-w-xl">
                {dealSuggestions.length > 0 ? (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                      A deal already exists — link this package to it?
                    </p>
                    {dealSuggestions.map((s) => (
                      <div
                        key={s.deal_id}
                        className="flex items-center gap-2 bg-white border rounded-md px-2.5 py-1.5 mb-1"
                      >
                        <span className="text-sm">
                          {s.address || 'Deal'}
                          <span className="text-gray-400">
                            {' '}
                            · {s.contact_name} · {s.status}
                            {s.reason ? ` · ${s.reason}` : ''}
                          </span>
                        </span>
                        <button
                          onClick={() => linkDeal(s.deal_id)}
                          disabled={dealBusy}
                          className="ml-auto text-xs border rounded-md px-2 py-1 hover:bg-gray-100 transition disabled:opacity-50"
                        >
                          Link
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    No existing deal found for this property or client.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm">Or create the deal from this offer:</span>
                  <select
                    className="border rounded-md px-2 py-1.5 text-sm"
                    value={dealTypeSel}
                    onChange={(e) => setDealTypeSel(e.target.value)}
                  >
                    <option value="buyer">Buyer deal</option>
                    <option value="seller">Seller deal</option>
                    <option value="lease">Lease deal</option>
                  </select>
                  <button
                    onClick={createDeal}
                    disabled={dealBusy}
                    className="text-sm bg-black text-white px-3 py-1.5 rounded-md hover:bg-gray-800 transition disabled:opacity-50"
                  >
                    {dealBusy ? 'Working…' : 'Create deal'}
                  </button>
                </div>
                {dealPrefill && (
                  <p className="text-xs text-gray-400">
                    It starts as {dealPrefill.status}
                    {dealPrefill.closing_date ? `, closing ${dealPrefill.closing_date}` : ''} —
                    taken from the offer. You can adjust it on the deal page.
                  </p>
                )}
              </div>
            )}
          </div>
          {!pkgLoaded && <p className="text-sm text-gray-400 mt-1">Loading this package…</p>}
          {saveState && <p className="text-xs text-gray-400 mt-1">{saveState}</p>}
          {pkgLoaded && (
            <p className="text-xs text-amber-600 mt-1">
              Fields highlighted amber still need completing.
            </p>
          )}
        </div>

        {/* FORM TABS */}
        <div className="flex flex-wrap gap-2 border-b pb-4">
          {(
            [
              ['offer', `Offer — Form ${apsForm}`],
              ['801', 'Form 801 — Offer Summary'],
              ['coop', 'Confirmation of Co-operation — 320'],
              ['rep', 'Representation Agreement — 371/372'],
              ['listing', 'Listing Agreement — 271/272'],
              ['library', 'Add from Library'],
              ['files', `Package Files${pkgDocs.length ? ` (${pkgDocs.length})` : ''}`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => {
                // Leaving a form tab saves its PDF into the package
                // first, so the package never lacks a form you've
                // been working on.
                const leaving = formForTab()
                if (leaving && key !== tab) void silentSavePdf(leaving, dealSignature, true)
                setTab(key as any)
                // A preview belongs to its form — switching tabs clears it,
                // so a Form 100 preview never lingers on the 801 tab.
                setResults([])
                setPreviewUrl('')
                setMissing([])
                setGenError('')
                setActionNote('')
                setPartialNote('')
              }}
              className={`px-4 py-2 rounded-full text-sm border transition ${
                tab === key ||
                (key === 'library' && ['nof', 'waiver', 'amend', 'disclosure', 'remove', 'release', 'consent', 'lstadmin'].includes(tab))
                  ? 'bg-black text-white'
                  : 'hover:bg-gray-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* LISTING DOCUMENTS */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>MLS Listing &amp; Schedule B</h2>
          <div>
            <p className="text-sm text-gray-600">
              Upload the MLS listing (the REALM printout — PDF or photo) and I'll fill what's
              still blank from it — seller names and the listing agent's email included, if
              they're on it.
            </p>
            <div className="flex items-center gap-3 mt-2">
              <label className="text-sm border px-3 py-2 rounded-md hover:bg-gray-100 transition cursor-pointer whitespace-nowrap">
                {sheetBusy
                  ? 'Reading…'
                  : sheetUploaded
                    ? 'MLS listing on file — replace it'
                    : 'Upload MLS listing'}
                <input
                  type="file"
                  accept=".pdf,image/*"
                  className="hidden"
                  disabled={sheetBusy}
                  onChange={(e) => {
                    onSheetUpload(e.target.files?.[0] || null)
                    e.target.value = ''
                  }}
                />
              </label>
              {sheetNote && <span className="text-sm text-gray-600">{sheetNote}</span>}
            </div>
          </div>
          <div className="border-t pt-4 mt-2">
            <p className="text-sm text-gray-600">
              Schedule B comes with the listing — download it from REALM and add it here, and it
              goes into this package. (The listing data feed carries details, not documents, so
              this one can't be pulled automatically.)
            </p>
            <div className="flex items-center gap-3 mt-2">
              <label className="text-sm border px-3 py-2 rounded-md hover:bg-gray-100 transition cursor-pointer whitespace-nowrap">
                {pkgDocs.some((d: any) => d.form === 'schedule_b')
                  ? 'Schedule B in package — replace it'
                  : 'Add Schedule B (PDF)'}
                <input
                  type="file"
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => {
                    onSchedBUpload(e.target.files?.[0] || null)
                    e.target.value = ''
                  }}
                />
              </label>
            </div>
            {pkgDocs.some((d: any) => d.form === 'schedule_b') && (
              <div className="flex items-center gap-3 mt-3">
                <button
                  onClick={onFillSchedB}
                  disabled={schedBFillBusy}
                  className="text-sm border px-3 py-2 rounded-md hover:bg-gray-100 transition disabled:opacity-50 whitespace-nowrap"
                >
                  {schedBFillBusy ? 'Filling…' : 'Fill names & address onto the Schedule B'}
                </button>
                {schedBFillNote && <span className="text-sm text-gray-600">{schedBFillNote}</span>}
              </div>
            )}
            <p className="text-xs text-gray-400 mt-2">
              The fill adds the buyers, sellers and property from this package onto a copy of
              the flattened Schedule B (still editable) — the original stays untouched.
            </p>
          </div>
        </div>

        {/* PROPERTY */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Property</h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className={labelCls}>Property type — picks the APS form</label>
              <select className={inputCls} value={propertyType} onChange={(e) => setPropertyType(e.target.value as 'freehold' | 'condo' | 'coop')}>
                <option value="freehold">Freehold — Form 100</option>
                <option value="condo">Condominium — Form 101</option>
                <option value="coop">Co-operative — Form 102</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Address</label>
              <input className={inputCls} style={miss(address)} value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>In the… (City of / Town of…)</label>
              <select className={inputCls} value={municipalityType} onChange={(e) => setMunicipalityType(e.target.value)}>
                <option value=""></option>
                <option value="City of">City of</option>
                <option value="Town of">Town of</option>
                <option value="Township of">Township of</option>
                <option value="Municipality of">Municipality of</option>
                <option value="Village of">Village of</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>City</label>
              <input className={inputCls} style={miss(city)} value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Municipality (if different)</label>
              <input className={inputCls} value={municipality} onChange={(e) => setMunicipality(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>PIN</label>
              <input className={inputCls} value={pin} onChange={(e) => setPin(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Frontage</label>
              <div className="flex gap-2">
                <input className={inputCls} placeholder="40.06" value={frontage} onChange={(e) => setFrontage(e.target.value)} />
                <select className="border p-3 rounded-md" value={frontageUnit} onChange={(e) => setFrontageUnit(e.target.value)}>
                  <option value="feet">feet</option>
                  <option value="metres">metres</option>
                </select>
              </div>
            </div>
            <div>
              <label className={labelCls}>Depth</label>
              <div className="flex gap-2">
                <input className={inputCls} placeholder="100.1" value={depth} onChange={(e) => setDepth(e.target.value)} />
                <select className="border p-3 rounded-md" value={depthUnit} onChange={(e) => setDepthUnit(e.target.value)}>
                  <option value="feet">feet</option>
                  <option value="metres">metres</option>
                </select>
              </div>
            </div>
            <div>
              <label className={labelCls}>Fronting on the *</label>
              <select className={inputCls} style={miss(frontageSide)} value={frontageSide} onChange={(e) => setFrontageSide(e.target.value)}>
                <option value=""></option>
                <option value="North">North</option>
                <option value="South">South</option>
                <option value="East">East</option>
                <option value="West">West</option>
                <option value="Northeast">Northeast</option>
                <option value="Northwest">Northwest</option>
                <option value="Southeast">Southeast</option>
                <option value="Southwest">Southwest</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Side of (street)</label>
              <input className={inputCls} value={frontageStreet} onChange={(e) => setFrontageStreet(e.target.value)} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Legal description</label>
            <textarea className={inputCls} style={miss(legalDescription)} rows={2} value={legalDescription} onChange={(e) => setLegalDescription(e.target.value)} />
          </div>
        </div>

        {/* CONDO — Form 101 details */}
        <div className={tab === 'offer' && propertyType === 'condo' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Condominium — Form 101</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Unit type (Apartment / Townhouse / Suite / Unit)</label>
              <input className={inputCls} value={cdUnitType} onChange={(e) => setCdUnitType(e.target.value)} placeholder="Apartment" />
            </div>
            <div>
              <label className={labelCls}>Unit number</label>
              <input className={inputCls} style={miss(cdUnitNo)} value={cdUnitNo} onChange={(e) => setCdUnitNo(e.target.value)} placeholder="1207" />
            </div>
            <div>
              <label className={labelCls}>Condominium corporation (legal name)</label>
              <input className={inputCls} style={miss(cdCorp)} value={cdCorp} onChange={(e) => setCdCorp(e.target.value)} placeholder="Durham Standard Condominium Corporation" />
            </div>
            <div>
              <label className={labelCls}>Condominium Plan No.</label>
              <input className={inputCls} style={miss(cdPlan)} value={cdPlan} onChange={(e) => setCdPlan(e.target.value)} placeholder="DSCC 456" />
            </div>
            <div>
              <label className={labelCls}>Level No.</label>
              <input className={inputCls} value={cdLevel} onChange={(e) => setCdLevel(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Building No.</label>
              <input className={inputCls} value={cdBuilding} onChange={(e) => setCdBuilding(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Parking space(s) — number(s)</label>
              <input className={inputCls} value={cdParkingNo} onChange={(e) => setCdParkingNo(e.target.value)} placeholder="P2-145" />
            </div>
            <div>
              <label className={labelCls}>Parking — level(s)</label>
              <input className={inputCls} value={cdParkingLevel} onChange={(e) => setCdParkingLevel(e.target.value)} placeholder="Level 2" />
            </div>
            <div>
              <label className={labelCls}>Locker(s) — number(s)</label>
              <input className={inputCls} value={cdLockerNo} onChange={(e) => setCdLockerNo(e.target.value)} placeholder="L-88" />
            </div>
            <div>
              <label className={labelCls}>Locker — level(s)</label>
              <input className={inputCls} value={cdLockerLevel} onChange={(e) => setCdLockerLevel(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Common expenses — $ per month</label>
              <input className={inputCls} value={cdCommonExpenses} onChange={(e) => setCdCommonExpenses(e.target.value)} placeholder="385.50" />
            </div>
            <div>
              <label className={labelCls}>Common expenses include</label>
              <input className={inputCls} value={cdCommonIncludes} onChange={(e) => setCdCommonIncludes(e.target.value)} placeholder="water, building insurance, parking" />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Parking and lockers — as described above or assigned as follows (¶8)</label>
              <input className={inputCls} value={cdParkingAssigned} onChange={(e) => setCdParkingAssigned(e.target.value)} placeholder="One underground parking space P2-145 and one locker L-88, as described above" />
            </div>
            <div>
              <label className={labelCls}>Parking/lockers — additional cost</label>
              <input className={inputCls} value={cdParkingCost} onChange={(e) => setCdParkingCost(e.target.value)} placeholder="no additional cost" />
            </div>
            <div>
              <label className={labelCls}>Property manager — name</label>
              <input className={inputCls} value={cdPmName} onChange={(e) => setCdPmName(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Property manager — address</label>
              <input className={inputCls} value={cdPmAddress} onChange={(e) => setCdPmAddress(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Property manager — phone</label>
              <input className={inputCls} value={cdPmPhone} onChange={(e) => setCdPmPhone(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Property manager — fax</label>
              <input className={inputCls} value={cdPmFax} onChange={(e) => setCdPmFax(e.target.value)} />
            </div>
          </div>
        </div>

        {/* CO-OP — Form 102 details */}
        <div className={tab === 'offer' && propertyType === 'coop' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Co-operative — Form 102</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Unit (exclusive right to occupy and use)</label>
              <input className={inputCls} style={miss(cpUnit)} value={cpUnit} onChange={(e) => setCpUnit(e.target.value)} placeholder="Suite 505" />
            </div>
            <div>
              <label className={labelCls}>Shares in the capital of the corporation</label>
              <input className={inputCls} style={miss(cpShares)} value={cpShares} onChange={(e) => setCpShares(e.target.value)} placeholder="125" />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Corporation (legal name)</label>
              <input className={inputCls} style={miss(cpCorp)} value={cpCorp} onChange={(e) => setCpCorp(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Parking space(s)</label>
              <input className={inputCls} value={cpParkingNo} onChange={(e) => setCpParkingNo(e.target.value)} placeholder="P-12" />
            </div>
            <div>
              <label className={labelCls}>Parking — level</label>
              <input className={inputCls} value={cpParkingLevel} onChange={(e) => setCpParkingLevel(e.target.value)} placeholder="Ground" />
            </div>
            <div>
              <label className={labelCls}>Locker</label>
              <input className={inputCls} value={cpLockerNo} onChange={(e) => setCpLockerNo(e.target.value)} placeholder="L-9" />
            </div>
            <div>
              <label className={labelCls}>Locker — level</label>
              <input className={inputCls} value={cpLockerLevel} onChange={(e) => setCpLockerLevel(e.target.value)} placeholder="Basement" />
            </div>
            <div>
              <label className={labelCls}>Maintenance expenses — $ per month</label>
              <input className={inputCls} value={cpMaintExpenses} onChange={(e) => setCpMaintExpenses(e.target.value)} placeholder="512" />
            </div>
            <div>
              <label className={labelCls}>Maintenance expenses include</label>
              <input className={inputCls} value={cpMaintIncludes} onChange={(e) => setCpMaintIncludes(e.target.value)} placeholder="heat, water, building insurance and parking" />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Parking and lockers — as described above or assigned as follows (¶8)</label>
              <input className={inputCls} value={cpParkingAssigned} onChange={(e) => setCpParkingAssigned(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Parking/lockers — additional cost</label>
              <input className={inputCls} value={cpParkingCost} onChange={(e) => setCpParkingCost(e.target.value)} placeholder="included in maintenance" />
            </div>
            <div>
              <label className={labelCls}>Board approval deadline (¶10 — if approval not obtained by)</label>
              <input type="date" className={inputCls} value={cpApprovalDate} onChange={(e) => setCpApprovalDate(e.target.value)} />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Property manager (name, address, phone — one line)</label>
              <input className={inputCls} value={cpPm} onChange={(e) => setCpPm(e.target.value)} />
            </div>
          </div>
        </div>

        {/* PARTIES */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Buyers &amp; Sellers</h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={labelCls}>Buyer legal names</label>
              {buyers.map((b, i) => (
                <input
                  key={i}
                  className={inputCls}
                  style={i === 0 ? miss(buyers.join('')) : undefined}
                  placeholder={`Buyer ${i + 1}`}
                  value={b}
                  onChange={(e) => setBuyerAt(i, e.target.value)}
                />
              ))}
            </div>
            <div className="space-y-2">
              <label className={labelCls}>Seller legal names</label>
              {sellers.map((s, i) => (
                <input
                  key={i}
                  className={inputCls}
                  style={i === 0 ? miss(sellers.join('')) : undefined}
                  placeholder={`Seller ${i + 1}`}
                  value={s}
                  onChange={(e) => setSellerAt(i, e.target.value)}
                />
              ))}
            </div>
          </div>
        </div>

        {/* TERMS */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Terms</h2>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Agreement date</label>
              <input type="date" className={inputCls} style={miss(agreementDate)} value={agreementDate} onChange={(e) => setAgreementDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Purchase price ($)</label>
              <input type="number" className={inputCls} style={miss(price)} value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Deposit ($)</label>
              <input type="number" className={inputCls} style={miss(deposit)} value={deposit} onChange={(e) => setDeposit(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Deposit due *</label>
              <select className={inputCls} style={miss(depositDueKind)} value={depositDueKind} onChange={(e) => setDepositDueKind(e.target.value)}>
                <option value=""></option>
                <option value="upon_acceptance">Upon Acceptance</option>
                <option value="other">Other (type it)</option>
              </select>
            </div>
            {depositDueKind === 'other' && (
              <div>
                <label className={labelCls}>Deposit due (text)</label>
                <input className={inputCls} placeholder="Within 24 hours of acceptance" value={depositDueText} onChange={(e) => setDepositDueText(e.target.value)} />
              </div>
            )}
            <div>
              <label className={labelCls}>Deposit holder</label>
              <input className={inputCls} value={depositHolder} onChange={(e) => setDepositHolder(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Irrevocable by *</label>
              <select className={inputCls} style={miss(irrevocableBy)} value={irrevocableBy} onChange={(e) => setIrrevocableBy(e.target.value)}>
                <option value=""></option>
                <option value="Buyer">Buyer</option>
                <option value="Seller">Seller</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Irrevocable time</label>
              <input className={inputCls} style={miss(irrevocableTime)} value={irrevocableTime} onChange={(e) => setIrrevocableTime(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Irrevocable date</label>
              <input type="date" className={inputCls} style={miss(irrevocableDate)} value={irrevocableDate} onChange={(e) => setIrrevocableDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Completion (closing) date</label>
              <input type="date" className={inputCls} style={miss(completionDate)} value={completionDate} onChange={(e) => setCompletionDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Title search date</label>
              <input type="date" className={inputCls} style={miss(titleSearchDate)} value={titleSearchDate} onChange={(e) => setTitleSearchDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>HST *</label>
              <select className={inputCls} style={miss(hst)} value={hst} onChange={(e) => setHst(e.target.value)}>
                <option value=""></option>
                <option value="in_addition">In addition to the Purchase Price</option>
                <option value="included">Included in the Purchase Price</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Schedules attached</label>
              <input className={inputCls} placeholder="B" value={schedules} onChange={(e) => setSchedules(e.target.value)} />
              <p className="text-xs text-gray-400 mt-1">
                Only the extra schedules — your clauses (Schedule A) are already part of the
                Form 100. Type B when the listing's Schedule B is attached; leave blank if none.
              </p>
            </div>
          </div>
        </div>

        {/* NOTICE DELIVERY */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Notice Delivery</h2>
          <p className="text-sm text-gray-500">
            The email addresses notices under this agreement are delivered to — they print on
            the Form 100. The buyer's agent is whoever is preparing this offer; the seller's
            agent's email usually comes off the REALM listing sheet.
          </p>
          <div className="grid grid-cols-2 gap-4 mt-3">
            <div>
              <label className={labelCls}>Buyer's agent email (ours)</label>
              <input className={inputCls} placeholder="agent@example.com" value={sellingEmail} onChange={(e) => setSellingEmail(e.target.value)} />
              <select
                className="w-full border p-2 rounded-md mt-2 text-sm text-gray-600"
                value={teamAgents.some((t) => t.email === sellingEmail) ? sellingEmail : ''}
                onChange={(e) => {
                  const t = teamAgents.find((x) => x.email === e.target.value)
                  if (t) {
                    setSellingEmail(t.email)
                    setSellingAgent(t.name)
                    if (t.phone) setSellingPhone(t.phone)
                  }
                }}
              >
                <option value="">…or pick who's preparing it</option>
                {teamAgents.map((t) => (
                  <option key={t.email} value={t.email}>
                    {t.name} — {t.email}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Seller's agent email (listing)</label>
              <input className={inputCls} placeholder="From the listing sheet" value={listingEmail} onChange={(e) => setListingEmail(e.target.value)} />
            </div>
          </div>
        </div>

        {/* BUYER'S LAWYER */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Buyer's Lawyer</h2>
          <div>
            <label className={labelCls}>Pick a lawyer our clients have used</label>
            <select
              className={inputCls}
              value={(() => {
                const i = lawyers.findIndex(
                  (lw) => lw.name === lawyerName && (lw.firm || '') === lawyerFirm
                )
                return i >= 0 ? String(i) : ''
              })()}
              onChange={(e) => pickLawyer(e.target.value)}
            >
              <option value="">— pick a lawyer —</option>
              {lawyers.map((lw, i) => (
                <option key={i} value={i}>
                  {lw.name}
                  {lw.firm ? ` — ${lw.firm}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4 mt-3">
            <div>
              <label className={labelCls}>Lawyer name</label>
              <input className={inputCls} value={lawyerName} onChange={(e) => setLawyerName(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Firm</label>
              <input className={inputCls} value={lawyerFirm} onChange={(e) => setLawyerFirm(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Address</label>
              <input className={inputCls} value={lawyerAddress} onChange={(e) => setLawyerAddress(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input className={inputCls} value={lawyerEmail} onChange={(e) => setLawyerEmail(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input className={inputCls} value={lawyerPhone} onChange={(e) => setLawyerPhone(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Fax</label>
              <input className={inputCls} value={lawyerFax} onChange={(e) => setLawyerFax(e.target.value)} />
            </div>
          </div>
          {!showAddLawyer ? (
            <button
              type="button"
              className="text-sm text-blue-700 underline mt-3"
              onClick={() => setShowAddLawyer(true)}
            >
              + Add a new lawyer to the list
            </button>
          ) : (
            <div className="border rounded-md p-3 mt-3 space-y-2">
              <p className="text-sm font-medium">New lawyer — saved to the list for next time</p>
              <div className="grid grid-cols-2 gap-3">
                <input className={inputCls} placeholder="Name" value={nlName} onChange={(e) => setNlName(e.target.value)} />
                <input className={inputCls} placeholder="Firm" value={nlFirm} onChange={(e) => setNlFirm(e.target.value)} />
                <input className={inputCls} placeholder="Email" value={nlEmail} onChange={(e) => setNlEmail(e.target.value)} />
                <input className={inputCls} placeholder="Phone" value={nlPhone} onChange={(e) => setNlPhone(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <button type="button" className="text-sm border px-3 py-2 rounded-md hover:bg-gray-100" onClick={addLawyer}>
                  Save to the list
                </button>
                <button type="button" className="text-sm px-3 py-2 text-gray-500" onClick={() => setShowAddLawyer(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* SELLER'S LAWYER */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Seller's Lawyer</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Lawyer name</label>
              <input className={inputCls} value={sellerLawyerName} onChange={(e) => setSellerLawyerName(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Firm</label>
              <input className={inputCls} value={sellerLawyerFirm} onChange={(e) => setSellerLawyerFirm(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Address</label>
              <input className={inputCls} value={sellerLawyerAddress} onChange={(e) => setSellerLawyerAddress(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input className={inputCls} value={sellerLawyerEmail} onChange={(e) => setSellerLawyerEmail(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Phone</label>
              <input className={inputCls} value={sellerLawyerPhone} onChange={(e) => setSellerLawyerPhone(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Fax</label>
              <input className={inputCls} value={sellerLawyerFax} onChange={(e) => setSellerLawyerFax(e.target.value)} />
            </div>
          </div>
        </div>

        {/* INCLUSIONS */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Chattels, Exclusions &amp; Rentals</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Chattels included (comma or one per line)</label>
              <textarea className={inputCls} rows={3} value={chattelsText} onChange={(e) => setChattelsText(e.target.value)} />
              <button
                type="button"
                onClick={insertStandardChattels}
                className="text-sm border px-3 py-1 rounded-md hover:bg-gray-100 transition mt-2"
              >
                Insert standard chattels
              </button>
            </div>
            <div>
              <label className={labelCls}>Exclusions</label>
              <textarea className={inputCls} rows={3} value={exclusionsText} onChange={(e) => setExclusionsText(e.target.value)} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Rental items</label>
            {rentals.map((r, i) => (
              <div key={i} className="flex gap-2 mt-2">
                <select
                  className={inputCls}
                  value={r.kind}
                  onChange={(e) =>
                    setRentals((prev) =>
                      prev.map((x, j) =>
                        j === i
                          ? { ...x, kind: e.target.value, desc: e.target.value === 'other' ? x.desc : '' }
                          : x
                      )
                    )
                  }
                >
                  <option value=""></option>
                  <option value="hot_water_tank">Hot water tank</option>
                  <option value="other">Other</option>
                </select>
                {r.kind === 'other' && (
                  <input className={inputCls} placeholder="What's rented?" value={r.desc} onChange={(e) => setRentals((prev) => prev.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)))} />
                )}
                <input className={inputCls} placeholder="$ / month" type="number" value={r.monthly} onChange={(e) => setRentals((prev) => prev.map((x, j) => (j === i ? { ...x, monthly: e.target.value } : x)))} />
                <button className="text-red-500 text-sm px-2" onClick={() => setRentals((prev) => prev.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button className="text-sm border px-3 py-1 rounded-md hover:bg-gray-100 transition mt-2" onClick={() => setRentals((prev) => [...prev, { kind: '', desc: '', monthly: '' }])}>
              + Add rental item
            </button>
          </div>
        </div>

        {/* BROKERAGES */}
        <div className={tab === '801' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Brokerages &amp; Submission (for the 801)</h2>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Listing brokerage</label>
              <input className={inputCls} value={listingBrokerage} onChange={(e) => setListingBrokerage(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Listing agent</label>
              <input className={inputCls} style={miss(listingAgent)} value={listingAgent} onChange={(e) => setListingAgent(e.target.value)} />
              <select
                className="w-full border p-2 rounded-md mt-2 text-sm text-gray-600"
                value={teamAgents.some((t) => t.name === listingAgent) ? listingAgent : ''}
                onChange={(e) => {
                  const t = teamAgents.find((x) => x.name === e.target.value)
                  if (t) {
                    setListingAgent(t.name)
                    if (t.phone) setListingPhone(t.phone)
                    if (t.email) setListingEmail(t.email)
                  }
                }}
              >
                <option value="">…or pick a team agent</option>
                {teamAgents.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Listing phone</label>
              <input className={inputCls} value={listingPhone} onChange={(e) => setListingPhone(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Selling brokerage (ours)</label>
              <input className={inputCls} value={sellingBrokerage} onChange={(e) => setSellingBrokerage(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Selling agent</label>
              <input className={inputCls} style={miss(sellingAgent)} value={sellingAgent} onChange={(e) => setSellingAgent(e.target.value)} />
              <select
                className="w-full border p-2 rounded-md mt-2 text-sm text-gray-600"
                value={teamAgents.some((t) => t.name === sellingAgent) ? sellingAgent : ''}
                onChange={(e) => {
                  const t = teamAgents.find((x) => x.name === e.target.value)
                  if (t) {
                    setSellingAgent(t.name)
                    if (t.phone) setSellingPhone(t.phone)
                    if (t.email) setSellingEmail(t.email)
                  }
                }}
              >
                <option value="">…or pick a team agent</option>
                {teamAgents.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Selling phone</label>
              <input className={inputCls} value={sellingPhone} onChange={(e) => setSellingPhone(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Offer submitted via</label>
              <input className={inputCls} style={miss(submittedVia)} value={submittedVia} onChange={(e) => setSubmittedVia(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Submitted at (time)</label>
              <input className={inputCls} style={miss(submittedTime)} placeholder="6:45 p.m." value={submittedTime} onChange={(e) => setSubmittedTime(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Submitted date</label>
              <input type="date" className={inputCls} style={miss(submittedDate)} value={submittedDate} onChange={(e) => setSubmittedDate(e.target.value)} />
            </div>
          </div>
        </div>

        {/* CLAUSES */}
        <div className={tab === 'offer' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Clauses</h2>
          <div>
            <p className={labelCls}>Standard Offer Clauses — in every offer</p>
            <ul className="list-disc pl-6 text-sm text-gray-600 mt-1">
              {(LIB.standards || []).map((s: any) => (
                <li key={s.id}>{s.title}</li>
              ))}
            </ul>
          </div>
          <div className="border rounded-md p-3 space-y-4">
            <div>
              <p className={labelCls}>Financing condition — Clause B deadline</p>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-sm">
                <span>Conditional until</span>
                <input className="border p-2 rounded-md w-24" value={finTime} onChange={(e) => setFinTime(e.target.value)} />
                <span>on the</span>
                <input type="number" min={1} max={10} className="border p-2 rounded-md w-16" value={finDays} onChange={(e) => setFinDays(e.target.value)} />
                <span>banking day after the date of acceptance</span>
              </div>
              <p className="text-xs text-gray-500 mt-2">{clausePreview('B', finDays, finTime)}</p>
            </div>
            <div>
              <p className={labelCls}>Home inspection condition — Clause C deadline</p>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-sm">
                <span>Inspection by a registered home inspector, at the buyer's expense, by</span>
                <input className="border p-2 rounded-md w-24" value={inspTime} onChange={(e) => setInspTime(e.target.value)} />
                <span>on the</span>
                <input type="number" min={1} max={10} className="border p-2 rounded-md w-16" value={inspDays} onChange={(e) => setInspDays(e.target.value)} />
                <span>banking day after the date of acceptance</span>
              </div>
              <p className="text-xs text-gray-500 mt-2">{clausePreview('C', inspDays, inspTime)}</p>
            </div>
            <p className="text-xs text-gray-400">
              The wording above is the actual clause — Schedule A is edited to match these
              answers. Standard wording: 6:00 p.m. on the fifth banking day.
            </p>
          </div>
          <div>
            <p className={labelCls}>Standard Offer Clauses — in every offer</p>
            <div className="border rounded-md p-3 space-y-2 mt-1">
              {((LIB.standards || []) as any[]).map((s: any) => {
                const key = s.code || s.id
                return (
                  <label key={key} className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={stdCodes.includes(key)}
                      onChange={() => toggleStd(key)}
                    />
                    <span>{s.title}</span>
                  </label>
                )
              })}
              <p className="text-xs text-gray-400 pt-1">
                These come ticked on every offer. Untick one to leave it out of THIS offer
                only — the next offer starts with all seven ticked again.
              </p>
            </div>
          </div>
          <div>
            <p className={labelCls}>Additional clauses</p>
            <div className="border rounded-md max-h-96 overflow-y-auto p-3 space-y-2 mt-1">
              {(LIB.options || []).map((opt: any) => (
                <div key={opt.code}>
                  <label className="flex items-start gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={selectedClauses.includes(opt.code)}
                      onChange={() => toggleClause(opt.code)}
                    />
                    <span>
                      <span className="font-medium">{opt.code}</span> — {opt.title}
                    </span>
                  </label>
                  {selectedClauses.includes(opt.code) && renderBlankInputs(opt)}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* COOP — FORM 320 */}
        <div className={tab === 'coop' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Confirmation of Co-operation — Form 320</h2>
          <p className="text-sm text-gray-600">
            Two things decide what gets ticked on the 320: how the buyer is represented, and —
            when we're the co-operating brokerage — what's payable to us. The brokerages
            themselves come from your answers on the Form 801 tab.
          </p>
          <div>
            <label className={labelCls}>Type of representation *</label>
            <select className={inputCls} value={coopRepresentation} onChange={(e) => setCoopRepresentation(e.target.value)}>
              <option value="coop">Co-operating brokerage — we represent the buyer (designated representation, our usual)</option>
              <option value="same_brokerage_diff_reps">Same brokerage as the listing — different designated representatives (no multiple representation)</option>
              <option value="multiple_brokerage">Multiple representation — our brokerage represents both sides, with a Representation Agreement with the buyer</option>
              <option value="multiple_same_rep">Multiple representation — the same designated representative acts for both seller and buyer</option>
              <option value="sold_by_us_direct">Our own listing, sold to our buyer — the buyer pays us directly</option>
              <option value="sold_by_us_agreement">Our own listing, sold to our buyer — paid under the commission agreement</option>
            </select>
            <p className="text-xs text-gray-400 mt-1">
              Anything other than co-operating means the listing side is ours too — both
              brokerage blocks on page 2 of the form get filled in.
            </p>
          </div>
          {coopRepresentation === 'coop' && (
            <>
              <div>
                <label className={labelCls}>Co-operating commission is</label>
                <select className={inputCls} value={coopPayBasis} onChange={(e) => setCoopPayBasis(e.target.value)}>
                  <option value="mls">As indicated in the MLS information (amount below)</option>
                  <option value="follows">Paid as follows (describe it)</option>
                </select>
              </div>
              {coopPayBasis === 'mls' ? (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Payable to co-operating brokerage (%) *</label>
                    <input className={inputCls} style={miss(coopShare)} placeholder="2.5" value={coopShare} onChange={(e) => setCoopShare(e.target.value)} />
                  </div>
                  <div>
                    <label className={labelCls}>Of</label>
                    <input className={inputCls} value={coopBasis} onChange={(e) => setCoopBasis(e.target.value)} />
                  </div>
                  <p className="text-xs text-gray-400 col-span-2">
                    Prints on the form as “{coopShare || '…'}% {coopBasis}, plus HST”.
                  </p>
                </div>
              ) : (
                <div>
                  <label className={labelCls}>Paid as follows</label>
                  <input className={inputCls} placeholder="e.g. a flat fee of $5,000" value={coopPayText} onChange={(e) => setCoopPayText(e.target.value)} />
                </div>
              )}
            </>
          )}
          <p className="text-sm text-gray-500">
            Selling brokerage: <span className="font-medium">{sellingBrokerage}</span>
            {sellingAgent ? ` (${sellingAgent})` : ''} · Listing brokerage:{' '}
            <span className="font-medium">{listingBrokerage}</span>
            {listingAgent ? ` (${listingAgent})` : ''}
          </p>
        </div>

        {/* NOF — FORM 124 */}
        <div className={tab === 'nof' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Notice of Fulfillment of Conditions — Form 124</h2>
          <p className="text-sm text-gray-600">
            Sent after acceptance when the buyer has fulfilled a condition. The form quotes the
            condition word-for-word from the offer (including the deadline answers on the Offer
            tab). The receipt block at the bottom stays blank — the other side completes it when
            the notice is delivered to them.
          </p>
          <div>
            <label className={labelCls}>Condition(s) fulfilled</label>
            <div className="space-y-2">
              {(
                [
                  ['B', 'Financing condition (Clause B)'],
                  ['C', 'Home inspection condition (Clause C)'],
                ] as const
              ).map(([code, label]) => (
                <label key={code} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={fulConditions.includes(code)}
                    onChange={(e) =>
                      setFulConditions(
                        e.target.checked
                          ? [...fulConditions, code]
                          : fulConditions.filter((c) => c !== code)
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              The form's lines fit one full condition — when both are ready, the usual practice
              is one notice per condition.
            </p>
          </div>
          <div>
            <label className={labelCls}>Additional text (optional — printed after the quoted condition)</label>
            <textarea
              className={inputCls}
              rows={3}
              value={fulExtra}
              onChange={(e) => setFulExtra(e.target.value)}
              placeholder="Anything else the notice should say, in your words"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Dated at (place)</label>
              <input
                className={inputCls}
                placeholder={city || 'City'}
                value={fulPlace}
                onChange={(e) => setFulPlace(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Date signed</label>
              <input type="date" className={inputCls} value={fulDate} onChange={(e) => setFulDate(e.target.value)} />
            </div>
          </div>
        </div>

        {/* WAIVER — FORM 123 */}
        <div className={tab === 'waiver' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Waiver — Form 123</h2>
          <p className="text-sm text-gray-600">
            Sent after acceptance when the buyer waives a condition instead of fulfilling it.
            The form quotes the condition word-for-word from the offer. The receipt block at the
            bottom stays blank — the other side completes it on delivery.
          </p>
          <div>
            <label className={labelCls}>Condition(s) waived</label>
            <div className="space-y-2">
              {(
                [
                  ['B', 'Financing condition (Clause B)'],
                  ['C', 'Home inspection condition (Clause C)'],
                ] as const
              ).map(([code, label]) => (
                <label key={code} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={wavConditions.includes(code)}
                    onChange={(e) =>
                      setWavConditions(
                        e.target.checked
                          ? [...wavConditions, code]
                          : wavConditions.filter((c) => c !== code)
                      )
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              The form's lines fit one full condition — one waiver per condition is the usual
              practice.
            </p>
          </div>
          <div>
            <label className={labelCls}>Additional text (optional — printed after the quoted condition)</label>
            <textarea
              className={inputCls}
              rows={3}
              value={wavExtra}
              onChange={(e) => setWavExtra(e.target.value)}
              placeholder="Anything else the waiver should say, in your words"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Dated at (place)</label>
              <input
                className={inputCls}
                placeholder={city || 'City'}
                value={wavPlace}
                onChange={(e) => setWavPlace(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Date signed</label>
              <input type="date" className={inputCls} value={wavDate} onChange={(e) => setWavDate(e.target.value)} />
            </div>
          </div>
        </div>

        {/* AMENDMENT */}
        <div className={tab === 'amend' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Amendment — Form 120</h2>
          <p className="text-sm text-gray-600">
            Changes the signed agreement — a closing-date move, a price change, anything agreed
            after acceptance. Say what comes out under Delete and what replaces it under Insert,
            in the agreement's own words. The buyer, seller, property and original agreement date
            come from the Offer tab.
          </p>
          <div>
            <label className={labelCls}>Delete (the wording being removed)</label>
            <textarea
              className={inputCls}
              rows={3}
              value={amdDelete}
              onChange={(e) => setAmdDelete(e.target.value)}
              placeholder="e.g. The Completion Date in the Agreement of Purchase and Sale is December 15, 2026."
            />
          </div>
          <div>
            <label className={labelCls}>Insert (the replacement wording)</label>
            <textarea
              className={inputCls}
              rows={3}
              value={amdInsert}
              onChange={(e) => setAmdInsert(e.target.value)}
              placeholder="e.g. The Completion Date in the Agreement of Purchase and Sale is December 22, 2026."
            />
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>This amendment is irrevocable by</label>
              <select className={inputCls} value={amdBy} onChange={(e) => setAmdBy(e.target.value)}>
                <option value="Buyer">Buyer</option>
                <option value="Seller">Seller</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Until (time)</label>
              <input className={inputCls} value={amdTime} onChange={(e) => setAmdTime(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>On (date)</label>
              <input type="date" className={inputCls} value={amdDate} onChange={(e) => setAmdDate(e.target.value)} />
            </div>
          </div>
          <p className="text-xs text-gray-500">
            Signatures, the acceptance line and the acknowledgement blocks stay blank — they're
            completed when the amendment is signed and delivered.
          </p>
        </div>

        {/* DISCLOSURE */}
        <div className={tab === 'disclosure' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Disclosure of Interest — Form 161</h2>
          <p className="text-sm text-gray-600">
            Used rarely — when you (or a related person: spouse, family, a company you control)
            have an interest in the property being sold. TRESA requires this disclosure before an
            offer is made. The registrant and brokerage default to the selling side of this deal.
          </p>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Registrant name</label>
              <input
                className={inputCls}
                value={dscRegistrant}
                onChange={(e) => setDscRegistrant(e.target.value)}
                placeholder="Selling agent (auto)"
              />
            </div>
            <div>
              <label className={labelCls}>Registered as</label>
              <select className={inputCls} value={dscDesignation} onChange={(e) => setDscDesignation(e.target.value)}>
                <option value="Salesperson">Salesperson</option>
                <option value="Broker">Broker</option>
                <option value="Broker of Record">Broker of Record</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Brokerage</label>
              <input
                className={inputCls}
                value={dscBrokerage}
                onChange={(e) => setDscBrokerage(e.target.value)}
                placeholder="Selling brokerage (auto)"
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Explanation — the nature of the interest</label>
            <textarea
              className={inputCls}
              rows={3}
              value={dscExplanation}
              onChange={(e) => setDscExplanation(e.target.value)}
              placeholder="e.g. The Registrant is the spouse of the Seller and therefore has an indirect interest in the Property as a related person under TRESA."
            />
          </div>
          <div>
            <label className={labelCls}>Facts affecting the value of the property</label>
            <textarea
              className={inputCls}
              rows={3}
              value={dscFacts}
              onChange={(e) => setDscFacts(e.target.value)}
              placeholder="A full disclosure of all facts within your knowledge that affect or will affect the value — or that there are none beyond the listing materials."
            />
          </div>
          <p className="text-xs text-gray-500">
            Signatures, dates and the buyer acknowledgement stay blank — they're completed when
            the disclosure is signed and delivered to the buyer.
          </p>
        </div>

        {/* REPRESENTATION — Forms 371 (Buyer) / 372 (Tenant), designated
            representation (the FC Group is always designated). The
            answers live in deal.rep and feed buildRepForm. */}
        <div className={tab === 'rep' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Representation Agreement — {repKind === '372' ? 'Form 372 (Tenant)' : 'Form 371 (Buyer)'}</h2>
          <p className="text-sm text-gray-600">
            Designated representation, as always for the FC Group. Client names prefill from the
            offer's buyers — adjust if the agreement names differ. Signatures, initials and the
            acknowledgement date stay blank for signing.
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setRepKind('371')}
              className={`px-4 py-2 rounded-full text-sm border transition ${repKind === '371' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Buyer — Form 371
            </button>
            <button
              onClick={() => setRepKind('372')}
              className={`px-4 py-2 rounded-full text-sm border transition ${repKind === '372' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Tenant — Form 372
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>{repKind === '372' ? 'Tenant 1' : 'Buyer 1'}</label>
              <input className={inputCls} value={repClient1} onChange={(e) => setRepClient1(e.target.value)} placeholder="Full legal name" />
            </div>
            <div>
              <label className={labelCls}>{repKind === '372' ? 'Tenant 2 (if any)' : 'Buyer 2 (if any)'}</label>
              <input className={inputCls} value={repClient2} onChange={(e) => setRepClient2(e.target.value)} placeholder="Full legal name" />
            </div>
            <div>
              <label className={labelCls}>Client address</label>
              <input className={inputCls} value={repClientAddress} onChange={(e) => setRepClientAddress(e.target.value)} placeholder="Street address" />
            </div>
            {repKind === '371' ? (
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Municipality</label>
                  <input className={inputCls} value={repMunicipality} onChange={(e) => setRepMunicipality(e.target.value)} placeholder="Whitby" />
                </div>
                <div>
                  <label className={labelCls}>Postal code</label>
                  <input className={inputCls} value={repPostal} onChange={(e) => setRepPostal(e.target.value)} placeholder="L1N 0A1" />
                </div>
              </div>
            ) : (
              <div>
                <label className={labelCls}>Designated representative 2 (if any)</label>
                <input className={inputCls} value={repRep2} onChange={(e) => setRepRep2(e.target.value)} placeholder="Name, Designation" />
              </div>
            )}
            <div>
              <label className={labelCls}>Designated representative 1</label>
              <input className={inputCls} value={repRep1} onChange={(e) => setRepRep1(e.target.value)} placeholder="Tim Fennessey, Salesperson" />
            </div>
            {repKind === '371' && (
              <div>
                <label className={labelCls}>Designated representative 2 (if any)</label>
                <input className={inputCls} value={repRep2} onChange={(e) => setRepRep2(e.target.value)} placeholder="Name, Designation" />
              </div>
            )}
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Term starts</label>
              <input type="date" className={inputCls} value={repStartDate} onChange={(e) => setRepStartDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Commencing at (time, if any)</label>
              <input className={inputCls} value={repStartTime} onChange={(e) => setRepStartTime(e.target.value)} placeholder="e.g. 12:00 p.m." />
            </div>
            <div>
              <label className={labelCls}>Term expires (11:59 p.m.)</label>
              <input type="date" className={inputCls} value={repEndDate} onChange={(e) => setRepEndDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Property type / use</label>
              <input className={inputCls} value={repPropType} onChange={(e) => setRepPropType(e.target.value)} placeholder="e.g. Residential resale" />
            </div>
            <div>
              <label className={labelCls}>Geographic location</label>
              <input className={inputCls} value={repGeo} onChange={(e) => setRepGeo(e.target.value)} placeholder="e.g. Durham Region" />
            </div>
            <div>
              <label className={labelCls}>Holdover period (days)</label>
              <input className={inputCls} value={repHoldover} onChange={(e) => setRepHoldover(e.target.value)} placeholder="90" />
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Commission on a purchase — % of sale price</label>
              <input className={inputCls} value={repCommPct} onChange={(e) => setRepCommPct(e.target.value)} placeholder="2.5" />
            </div>
            <div>
              <label className={labelCls}>…or other purchase commission wording</label>
              <input className={inputCls} value={repCommOther} onChange={(e) => setRepCommOther(e.target.value)} placeholder="Only if not a straight %" />
            </div>
            <div>
              <label className={labelCls}>Commission on a lease</label>
              <input className={inputCls} value={repCommLease} onChange={(e) => setRepCommLease(e.target.value)} placeholder="e.g. One month's rent plus HST" />
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Brokerage address (line 1)</label>
              <input className={inputCls} value={repBrokerageAddress} onChange={(e) => setRepBrokerageAddress(e.target.value)} placeholder="Brokerage street address" />
            </div>
            <div>
              <label className={labelCls}>Brokerage address (line 2)</label>
              <input className={inputCls} value={repBrokerageAddress2} onChange={(e) => setRepBrokerageAddress2(e.target.value)} placeholder="City, province, postal code" />
            </div>
            <div>
              <label className={labelCls}>Brokerage phone</label>
              <input className={inputCls} value={repBrokeragePhone} onChange={(e) => setRepBrokeragePhone(e.target.value)} placeholder="Brokerage phone" />
            </div>
          </div>
          <div>
            <label className={labelCls}>Schedule A — additional terms (one paragraph per line)</label>
            <textarea
              className={inputCls}
              rows={4}
              value={repSchedA}
              onChange={(e) => setRepSchedA(e.target.value)}
              placeholder="Anything beyond the printed agreement goes here — it prints on the Schedule A page under the client's name."
            />
          </div>
          <p className="text-xs text-gray-500">
            The brokerage name is fixed: RE/MAX HALLMARK FIRST GROUP REALTY LTD. Use Preview to
            check the filled form, then Save to package.
          </p>
        </div>

        {/* LISTING — Forms 271 (Seller) / 272 (Landlord), designated
            representation. Answers live in deal.listing. */}
        <div className={tab === 'listing' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Listing Agreement — {lstKind === '272' ? 'Form 272 (Landlord)' : 'Form 271 (Seller)'}</h2>
          <p className="text-sm text-gray-600">
            Designated representation, as always for the FC Group. Client names prefill from the
            offer's sellers and the property from the offer — adjust for a standalone listing.
            The price in words is spelled out from the figures automatically. Signatures and
            initials stay blank for signing.
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setLstKind('271')}
              className={`px-4 py-2 rounded-full text-sm border transition ${lstKind === '271' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Seller — Form 271
            </button>
            <button
              onClick={() => setLstKind('272')}
              className={`px-4 py-2 rounded-full text-sm border transition ${lstKind === '272' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Landlord — Form 272
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>{lstKind === '272' ? 'Landlord 1' : 'Seller 1'}</label>
              <input className={inputCls} value={lstClient1} onChange={(e) => setLstClient1(e.target.value)} placeholder="Full legal name" />
            </div>
            <div>
              <label className={labelCls}>{lstKind === '272' ? 'Landlord 2 (if any)' : 'Seller 2 (if any)'}</label>
              <input className={inputCls} value={lstClient2} onChange={(e) => setLstClient2(e.target.value)} placeholder="Full legal name" />
            </div>
            <div>
              <label className={labelCls}>Property</label>
              <input className={inputCls} value={lstProperty} onChange={(e) => setLstProperty(e.target.value)} placeholder="Street address, municipality" />
            </div>
            <div>
              <label className={labelCls}>{lstKind === '272' ? 'Rent (figures, CDN$)' : 'List price (figures, CDN$)'}</label>
              <input className={inputCls} value={lstPrice} onChange={(e) => setLstPrice(e.target.value)} placeholder={lstKind === '272' ? '2400' : '784900'} />
            </div>
            <div>
              <label className={labelCls}>Designated representative 1</label>
              <input className={inputCls} value={lstRep1} onChange={(e) => setLstRep1(e.target.value)} placeholder="Tim Fennessey, Salesperson" />
            </div>
            <div>
              <label className={labelCls}>Designated representative 2 (if any)</label>
              <input className={inputCls} value={lstRep2} onChange={(e) => setLstRep2(e.target.value)} placeholder="Name, Designation" />
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Listing period starts</label>
              <input type="date" className={inputCls} value={lstStartDate} onChange={(e) => setLstStartDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Commencing at (time, if any)</label>
              <input className={inputCls} value={lstStartTime} onChange={(e) => setLstStartTime(e.target.value)} placeholder="e.g. 12:00 p.m." />
            </div>
            <div>
              <label className={labelCls}>Expires (11:59 p.m.)</label>
              <input type="date" className={inputCls} value={lstEndDate} onChange={(e) => setLstEndDate(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Holdover period (days)</label>
              <input className={inputCls} value={lstHoldover} onChange={(e) => setLstHoldover(e.target.value)} placeholder="90" />
            </div>
            <div>
              <label className={labelCls}>Brokerage address (line 2 of the header)</label>
              <input className={inputCls} value={lstBrokerageAddress} onChange={(e) => setLstBrokerageAddress(e.target.value)} placeholder="Brokerage street address" />
            </div>
            <div>
              <label className={labelCls}>Brokerage phone</label>
              <input className={inputCls} value={lstBrokeragePhone} onChange={(e) => setLstBrokeragePhone(e.target.value)} placeholder="905 493-7355" />
            </div>
          </div>
          {lstKind === '271' ? (
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Total commission — % of sale price</label>
                <input className={inputCls} value={lstTotalPct} onChange={(e) => setLstTotalPct(e.target.value)} placeholder="5" />
              </div>
              <div>
                <label className={labelCls}>…or other total commission wording</label>
                <input className={inputCls} value={lstTotalOther} onChange={(e) => setLstTotalOther(e.target.value)} placeholder="Only if not a straight %" />
              </div>
              <div>
                <label className={labelCls}>Co-operating brokerage — % of sale price</label>
                <input className={inputCls} value={lstCoopPct} onChange={(e) => setLstCoopPct(e.target.value)} placeholder="2.5" />
              </div>
              <div>
                <label className={labelCls}>…or other co-op wording</label>
                <input className={inputCls} value={lstCoopOther} onChange={(e) => setLstCoopOther(e.target.value)} placeholder="Only if not a straight %" />
              </div>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Total commission (wording)</label>
                <input className={inputCls} value={lstTotalText} onChange={(e) => setLstTotalText(e.target.value)} placeholder="e.g. One month's rent plus HST" />
              </div>
              <div>
                <label className={labelCls}>Co-operating brokerage commission (wording)</label>
                <input className={inputCls} value={lstCoopText} onChange={(e) => setLstCoopText(e.target.value)} placeholder="e.g. 50% of one month's rent plus HST" />
              </div>
              <div>
                <label className={labelCls}>If the tenant buys — commission % of sale price</label>
                <input className={inputCls} value={lstPurchPct} onChange={(e) => setLstPurchPct(e.target.value)} placeholder="5" />
              </div>
              <div>
                <label className={labelCls}>…or other purchase wording</label>
                <input className={inputCls} value={lstPurchOther} onChange={(e) => setLstPurchOther(e.target.value)} placeholder="Only if not a straight %" />
              </div>
            </div>
          )}
          <div>
            <label className={labelCls}>Schedule A — additional terms (one paragraph per line)</label>
            <textarea
              className={inputCls}
              rows={4}
              value={lstSchedA}
              onChange={(e) => setLstSchedA(e.target.value)}
              placeholder="Anything beyond the printed agreement goes here — it prints on the Schedule A page."
            />
          </div>
          {lstKind === '272' && (
            <p className="text-xs text-amber-600">
              Note: the 272's renewal/option commission line on page 2 has no fillable field on
              the blank itself — if you need it set, put the wording in Schedule A.
            </p>
          )}
          <p className="text-xs text-gray-500">
            The brokerage name is fixed: RE/MAX HALLMARK FIRST GROUP REALTY LTD.
          </p>
        </div>

        {/* LIBRARY — the later-stage forms live here (Tim, 2026-10-22):
            the waiver, the amendment, the notice of fulfillment and
            the disclosure. NOT the team documents list — other files
            go in through Package Files. */}
        <div className={tab === 'library' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Add from Library — later-stage forms</h2>
          <p className="text-sm text-gray-600">
            These forms come after the offer is signed. Each one is completed right here in
            this package and saved into it, so it can be sent for signature on its own
            later — a week after acceptance is fine.
          </p>
          <div className="space-y-2">
            {(
              [
                ['nof', '124', 'Notice of Fulfillment — Form 124', 'When the buyer fulfils a condition — financing, inspection.'],
                ['waiver', '123', 'Waiver — Form 123', 'When the buyer waives a condition instead of fulfilling it.'],
                ['amend', '120', 'Amendment — Form 120', 'Changes the signed agreement — a closing-date move, a price change.'],
                ['disclosure', '161', 'Disclosure of Interest — Form 161', 'Rare — when you or a related person have an interest in the property.'],
                ['remove', '121', 'Notice to Remove Condition(s) — Form 121', 'When conditions are removed rather than fulfilled or waived.'],
                ['release', '122', 'Mutual Release — Form 122', 'Releases the deposit and ends the agreement when a deal dies.'],
                ['consent', '326', 'Multiple Representation Consent — Forms 325/326/328', 'Seller (325), buyer (326) or tenant (328) consent to multiple representation.'],
                ['lstadmin', '240', 'Listing Amendment / Suspension / Cancellation', 'Forms 240–242 (sale) and 212–214 (lease) — price changes, suspensions, cancellations.'],
              ] as const
            ).map(([key, code, label, blurb]) => {
              const inPkg = pkgDocs.some((d) => d.form === code)
              return (
                <div key={key} className="flex items-center gap-2 border rounded-lg px-3 py-2">
                  <span className="text-sm">
                    {label}
                    <span className="text-gray-400"> · {blurb}</span>
                    {inPkg && <span className="text-green-700 font-medium"> · In this package ✓</span>}
                  </span>
                  <button
                    onClick={() => {
                      setTab(key as any)
                      setResults([])
                      setPreviewUrl('')
                      setMissing([])
                      setGenError('')
                      setActionNote('')
                      setPartialNote('')
                    }}
                    className="ml-auto text-xs border rounded-md px-2 py-1 hover:bg-gray-100 transition whitespace-nowrap"
                  >
                    {inPkg ? 'Open / edit' : 'Start'}
                  </button>
                </div>
              )
            })}
          </div>
          <p className="text-xs text-gray-500">
            Looking for a team document or any other file? Those go in through Package
            Files (“Add a file”) instead.
          </p>
        </div>

        {/* NOTICE TO REMOVE CONDITIONS — Form 121 (Batch D). Answers in
            deal.removal; buyer/seller/agreement date/property come from
            the offer itself. */}
        <div className={tab === 'remove' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Notice to Remove Condition(s) — Form 121</h2>
          <p className="text-sm text-gray-600">
            For when conditions are removed outright rather than fulfilled (Form 124) or waived
            (Form 123). Buyer, seller, agreement date and property come from the offer — just give
            the deadline and the condition(s) being removed. Signatures stay blank for signing.
          </p>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Deadline time (include a.m./p.m.)</label>
              <input className={inputCls} value={remTime} onChange={(e) => setRemTime(e.target.value)} placeholder="11:59 p.m." />
            </div>
            <div>
              <label className={labelCls}>Deadline date</label>
              <input type="date" className={inputCls} value={remDate} onChange={(e) => setRemDate(e.target.value)} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Condition(s) being removed</label>
            <textarea className={inputCls} rows={4} value={remConditions} onChange={(e) => setRemConditions(e.target.value)} placeholder="e.g. The condition in paragraph 3 of Schedule A (arranging satisfactory financing) is hereby removed." />
          </div>
        </div>

        {/* MUTUAL RELEASE — Form 122 (Batch D). Answers in deal.release;
            deposit, brokerages and irrevocability default from the
            offer. The two brokerages share one printed line, so a very
            long brokerage name can crowd its half. */}
        <div className={tab === 'release' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Mutual Release — Form 122</h2>
          <p className="text-sm text-gray-600">
            When a deal dies and the deposit is released. The deposit, brokerages and
            irrevocability prefill from the offer — adjust who the deposit is payable to, and
            the rest follows. Signatures and the Confirmation of Acceptance stay blank.
          </p>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Deposit amount ($)</label>
              <input className={inputCls} value={relDeposit} onChange={(e) => setRelDeposit(e.target.value)} placeholder="50000" />
            </div>
            <div>
              <label className={labelCls}>Deposit in words (blank = derived from the amount)</label>
              <input className={inputCls} value={relDepositWords} onChange={(e) => setRelDepositWords(e.target.value)} placeholder="Fifty Thousand" />
            </div>
            <div>
              <label className={labelCls}>Deposit payable to (line 1)</label>
              <input className={inputCls} value={relPayable1} onChange={(e) => setRelPayable1(e.target.value)} placeholder="e.g. The Buyer" />
            </div>
            <div>
              <label className={labelCls}>Payable to (line 2, if any)</label>
              <input className={inputCls} value={relPayable2} onChange={(e) => setRelPayable2(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Listing brokerage</label>
              <input className={inputCls} value={relBrokListing} onChange={(e) => setRelBrokListing(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Co-operating brokerage</label>
              <input className={inputCls} value={relBrokCoop} onChange={(e) => setRelBrokCoop(e.target.value)} />
            </div>
          </div>
          <div className="grid md:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>This release is irrevocable by</label>
              <input className={inputCls} value={relIrrevBy} onChange={(e) => setRelIrrevBy(e.target.value)} placeholder="Buyer" />
            </div>
            <div>
              <label className={labelCls}>Irrevocable until (time, with a.m./p.m.)</label>
              <input className={inputCls} value={relIrrevTime} onChange={(e) => setRelIrrevTime(e.target.value)} placeholder="11:59 p.m." />
            </div>
            <div>
              <label className={labelCls}>Irrevocable date</label>
              <input type="date" className={inputCls} value={relIrrevDate} onChange={(e) => setRelIrrevDate(e.target.value)} />
            </div>
          </div>
        </div>

        {/* MULTIPLE REPRESENTATION CONSENT — Forms 325/326/328 (Batch D).
            Header-only forms: party, brokerage, property, optional
            comments. Initials and signatures stay blank. */}
        <div className={tab === 'consent' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Multiple Representation Consent — Form {cstKind}</h2>
          <p className="text-sm text-gray-600">
            The consent a client signs when the brokerage represents more than one party.
            Party, brokerage and property prefill from the offer/listing — initials and
            signatures stay blank for signing.
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setCstKind('325')}
              className={`px-4 py-2 rounded-full text-sm border transition ${cstKind === '325' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Seller — 325
            </button>
            <button
              onClick={() => setCstKind('326')}
              className={`px-4 py-2 rounded-full text-sm border transition ${cstKind === '326' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Buyer — 326
            </button>
            <button
              onClick={() => setCstKind('328')}
              className={`px-4 py-2 rounded-full text-sm border transition ${cstKind === '328' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Tenant — 328
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>{cstKind === '325' ? 'Seller name(s)' : cstKind === '326' ? 'Buyer name(s)' : 'Tenant name(s)'}</label>
              <input className={inputCls} value={cstParty} onChange={(e) => setCstParty(e.target.value)} placeholder="Prefills from the offer — override if needed" />
            </div>
            <div>
              <label className={labelCls}>Brokerage</label>
              <input className={inputCls} value={cstBrokerage} onChange={(e) => setCstBrokerage(e.target.value)} placeholder="RE/MAX HALLMARK FIRST GROUP REALTY LTD." />
            </div>
            <div>
              <label className={labelCls}>Property</label>
              <input className={inputCls} value={cstProperty} onChange={(e) => setCstProperty(e.target.value)} placeholder="Prefills from the listing/offer" />
            </div>
          </div>
          <div>
            <label className={labelCls}>Comments (optional, 2 lines)</label>
            <textarea className={inputCls} rows={2} value={cstComments} onChange={(e) => setCstComments(e.target.value)} />
          </div>
        </div>

        {/* LISTING ADMIN — Amendment (240/212), Suspension (241/213),
            Cancellation (242/214) (Batch D). Answers in
            deal.listing_admin; party/brokerage/property prefill from
            the Listing tab. */}
        <div className={tab === 'lstadmin' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Listing Amendment / Suspension / Cancellation — Form {admFormFor()}</h2>
          <p className="text-sm text-gray-600">
            Changes to a signed listing agreement. Party, brokerage and property prefill from
            the Listing tab — the MLS numbers and the change itself are answered here.
            Signatures and initials stay blank for signing.
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => setAdmKind('sale')}
              className={`px-4 py-2 rounded-full text-sm border transition ${admKind === 'sale' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Sale listing
            </button>
            <button
              onClick={() => setAdmKind('lease')}
              className={`px-4 py-2 rounded-full text-sm border transition ${admKind === 'lease' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Lease listing
            </button>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setAdmAction('amend')}
              className={`px-4 py-2 rounded-full text-sm border transition ${admAction === 'amend' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Amend — {admKind === 'sale' ? '240' : '212'}
            </button>
            <button
              onClick={() => setAdmAction('suspend')}
              className={`px-4 py-2 rounded-full text-sm border transition ${admAction === 'suspend' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Suspend — {admKind === 'sale' ? '241' : '213'}
            </button>
            <button
              onClick={() => setAdmAction('cancel')}
              className={`px-4 py-2 rounded-full text-sm border transition ${admAction === 'cancel' ? 'bg-black text-white' : 'hover:bg-gray-100'}`}
            >
              Cancel — {admKind === 'sale' ? '242' : '214'}
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>{admKind === 'sale' ? 'Seller name(s)' : 'Landlord name(s)'}</label>
              <input className={inputCls} value={admParty} onChange={(e) => setAdmParty(e.target.value)} placeholder="Prefills from the Listing tab" />
            </div>
            <div>
              <label className={labelCls}>Brokerage</label>
              <input className={inputCls} value={admBrokerage} onChange={(e) => setAdmBrokerage(e.target.value)} placeholder="RE/MAX HALLMARK FIRST GROUP REALTY LTD." />
            </div>
            <div>
              <label className={labelCls}>Property address</label>
              <input className={inputCls} value={admProperty} onChange={(e) => setAdmProperty(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>MLS number(s)</label>
              <input className={inputCls} value={admMls} onChange={(e) => setAdmMls(e.target.value)} placeholder="E14083510" />
            </div>
            <div>
              <label className={labelCls}>LBR ID</label>
              <input className={inputCls} value={admLbr} onChange={(e) => setAdmLbr(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Interboard MLS number</label>
              <input className={inputCls} value={admInterboard} onChange={(e) => setAdmInterboard(e.target.value)} />
            </div>
            <div>
              <label className={labelCls}>Board</label>
              <input className={inputCls} value={admBoard} onChange={(e) => setAdmBoard(e.target.value)} placeholder="e.g. TRREB" />
            </div>
            {admAction === 'amend' && (
              <div>
                <label className={labelCls}>Listing expiry date (as on the agreement)</label>
                <input className={inputCls} value={admListingExpiry} onChange={(e) => setAdmListingExpiry(e.target.value)} placeholder="e.g. January 31, 2027" />
              </div>
            )}
            {admAction !== 'amend' && (
              <div>
                <label className={labelCls}>Agreement expiry date</label>
                <input className={inputCls} value={admAgreementExpiry} onChange={(e) => setAdmAgreementExpiry(e.target.value)} placeholder="e.g. January 31, 2027" />
              </div>
            )}
          </div>
          {admAction === 'amend' && (
            <>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Current price</label>
                  <input className={inputCls} value={admCurrentPrice} onChange={(e) => setAdmCurrentPrice(e.target.value)} placeholder="$799,900" />
                </div>
                <div>
                  <label className={labelCls}>New price</label>
                  <input className={inputCls} value={admNewPrice} onChange={(e) => setAdmNewPrice(e.target.value)} placeholder="$784,900" />
                </div>
                <div>
                  <label className={labelCls}>Current expiry</label>
                  <input className={inputCls} value={admCurrentExpiry} onChange={(e) => setAdmCurrentExpiry(e.target.value)} />
                </div>
                <div>
                  <label className={labelCls}>New expiry</label>
                  <input className={inputCls} value={admNewExpiry} onChange={(e) => setAdmNewExpiry(e.target.value)} />
                </div>
              </div>
              <div>
                <label className={labelCls}>Amendment 3(a) — other changes (2 lines)</label>
                <textarea className={inputCls} rows={2} value={admAmendA} onChange={(e) => setAdmAmendA(e.target.value)} />
              </div>
              <div>
                <label className={labelCls}>Amendment 3(b) — other changes (2 lines)</label>
                <textarea className={inputCls} rows={2} value={admAmendB} onChange={(e) => setAdmAmendB(e.target.value)} />
              </div>
            </>
          )}
          {admAction === 'suspend' && (
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>Date of suspension</label>
                <input className={inputCls} value={admSuspFrom} onChange={(e) => setAdmSuspFrom(e.target.value)} placeholder="e.g. October 30, 2026" />
              </div>
              <div>
                <label className={labelCls}>Suspended until</label>
                <input className={inputCls} value={admSuspUntil} onChange={(e) => setAdmSuspUntil(e.target.value)} placeholder="e.g. November 15, 2026" />
              </div>
            </div>
          )}
          {admAction === 'cancel' && (
            <div>
              <label className={labelCls}>Cancellation reasons (first line is short — it follows the printed text)</label>
              <textarea className={inputCls} rows={2} value={admReasons} onChange={(e) => setAdmReasons(e.target.value)} />
            </div>
          )}
        </div>

        {/* PACKAGE FILES */}
        <div className={tab === 'files' ? sectionCls : 'hidden'}>
          <h2 className={h2Cls}>Package Files</h2>
          <p className="text-sm text-gray-600">
            Everything in this package, signed kept apart from unsigned — so the whole
            unsigned set can go out together through iinked Sign (button below).
          </p>
          <p className="text-xs text-gray-400">
            A form's PDF saves itself into the package as you work — when you switch tabs,
            step away, or every minute or so while editing. If a form is missing here, its
            tab's “Save to package” button adds it on the spot.
          </p>
          <div className="grid md:grid-cols-2 gap-4">
            {(['Unsigned', 'Signed'] as const).map((group) => {
              const docs = pkgDocs.filter((d) => (group === 'Signed' ? d.signed : !d.signed))
              return (
                <div key={group}>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                    {group}
                  </p>
                  <div className="space-y-2">
                    {docs.length === 0 && (
                      <p className="text-sm text-gray-400">
                        {group === 'Signed' ? 'Nothing signed yet.' : 'Nothing unsigned.'}
                      </p>
                    )}
                    {docs.map((doc) => (
                      <div key={doc.path} className="flex items-center gap-2 border rounded-lg px-3 py-2">
                        <button
                          onClick={async () => {
                            try {
                              const data = await pkgAct({ action: 'file_url', id: packageId, path: doc.path })
                              window.open(data.url, '_blank')
                            } catch (e: any) {
                              setActionNote(e.message)
                            }
                          }}
                          className="text-sm text-blue-700 underline text-left"
                        >
                          {doc.filename}
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              const data = await pkgAct({
                                action: 'set_doc_signed',
                                id: packageId,
                                path: doc.path,
                                signed: !doc.signed,
                              })
                              setPkgDocs(data.documents || [])
                            } catch (e: any) {
                              setActionNote(e.message)
                            }
                          }}
                          className="ml-auto text-xs border rounded-md px-2 py-1 hover:bg-gray-100 transition whitespace-nowrap"
                        >
                          {doc.signed ? 'Move to unsigned' : 'Mark signed'}
                        </button>
                        <button
                          onClick={async () => {
                            if (confirmRemove !== doc.path) {
                              setConfirmRemove(doc.path)
                              return
                            }
                            try {
                              const data = await pkgAct({
                                action: 'delete_doc',
                                id: packageId,
                                path: doc.path,
                              })
                              setPkgDocs(data.documents || [])
                              setConfirmRemove('')
                              setActionNote(`Removed ${doc.filename} from the package.`)
                            } catch (e: any) {
                              setActionNote(e.message)
                            }
                          }}
                          className={
                            confirmRemove === doc.path
                              ? 'text-xs border border-red-300 bg-red-50 text-red-700 rounded-md px-2 py-1 transition whitespace-nowrap'
                              : 'text-xs border rounded-md px-2 py-1 text-gray-500 hover:bg-red-50 hover:text-red-700 transition whitespace-nowrap'
                          }
                        >
                          {confirmRemove === doc.path ? 'Sure? Remove it' : 'Remove'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <div id="sign" className="flex flex-wrap items-center gap-2 pt-1 scroll-mt-20">
            <button
              onClick={() => pkgFileRef.current?.click()}
              className="text-sm border px-3 py-1.5 rounded-md hover:bg-gray-100 transition"
            >
              + Add a form or file
            </button>
            {pkgDocs.length > 0 && (
              <button
                onClick={() =>
                  window.open(`/api/offers/packages?id=${packageId}&download_all=1`, '_blank')
                }
                className="text-sm border px-3 py-1.5 rounded-md hover:bg-gray-100 transition"
              >
                Download all (.zip)
              </button>
            )}
            <button
              onClick={() => {
                if (!synOpen) {
                  const names = [...buyers, ...sellers].map((s) => String(s || '').trim()).filter(Boolean)
                  setSynSigners(names.map((name) => ({ name, email: '' })))
                  setSynPaths(
                    pkgDocs
                      .filter((d) => !d.signed && String(d.filename || '').toLowerCase().endsWith('.pdf'))
                      .map((d) => d.path)
                  )
                }
                setSynOpen(!synOpen)
              }}
              className="text-sm border px-3 py-1.5 rounded-md bg-blue-900 text-white hover:bg-blue-800 transition"
            >
              Send for signature — iinked Sign
            </button>
          </div>
          {synOpen && (
            <div className="border rounded-lg p-4 space-y-4 bg-gray-50">
              <p className="text-sm text-gray-700">
                This prepares the package inside iinked Sign as a <strong>draft</strong> — the
                filled values are printed into the pages first so nothing can shift — and then
                opens the iinked editor for you. Place the signature and initial spots there and
                send it from iinked. When everyone has signed, the signed copies and the audit
                certificate file themselves back into this package on their own.
              </p>
              {synInfo?.package_id && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="border rounded-md bg-white px-2 py-1">
                    In iinked: <strong>{synInfo.state || 'prepared'}</strong>
                    {synInfo.prepared_at
                      ? ` · prepared ${new Date(synInfo.prepared_at).toLocaleString()}`
                      : ''}
                  </span>
                  <button
                    disabled={synChecking}
                    onClick={async () => {
                      setSynChecking(true)
                      try {
                        const data = await pkgAct({ action: 'signature_status', id: packageId })
                        if (Array.isArray(data.documents)) setPkgDocs(data.documents)
                        if (data.status) setPkgStatus(data.status)
                        setActionNote(
                          data.state === 'executed'
                            ? `iinked: fully signed.${data.filed?.length ? ` Filed back: ${data.filed.join(', ')}.` : ' Signed copies are already filed here.'}`
                            : `iinked status: ${data.state}.`
                        )
                        refreshPkg()
                      } catch (e: any) {
                        setActionNote(e.message)
                      } finally {
                        setSynChecking(false)
                      }
                    }}
                    className="text-xs border rounded-md px-2 py-1 bg-white hover:bg-gray-100 transition disabled:opacity-50"
                  >
                    {synChecking ? 'Checking…' : 'Check iinked status'}
                  </button>
                </div>
              )}
              {synSends.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                    Sent to iinked from this package
                  </p>
                  <div className="space-y-2">
                    {synSends.map((s: any) => (
                      <div
                        key={s.package_id}
                        className="flex flex-wrap items-center gap-2 border rounded-md bg-white px-2 py-1.5 text-sm"
                      >
                        <span className="min-w-0">
                          {(s.docs || []).map((d: any) => d.filename).filter(Boolean).join(', ') ||
                            'Documents'}
                          <span className="text-gray-400">
                            {s.prepared_at
                              ? ` · prepared ${new Date(s.prepared_at).toLocaleString()}`
                              : ''}
                          </span>
                        </span>
                        <span className="ml-auto font-medium">{s.state || 'prepared'}</span>
                        <button
                          disabled={synChecking}
                          onClick={async () => {
                            setSynChecking(true)
                            try {
                              const data = await pkgAct({
                                action: 'signature_status',
                                id: packageId,
                                syngrafii_package_id: s.package_id,
                              })
                              if (Array.isArray(data.documents)) setPkgDocs(data.documents)
                              if (Array.isArray(data.sends)) setSynSends(data.sends)
                              if (data.status) setPkgStatus(data.status)
                              setActionNote(
                                data.state === 'executed'
                                  ? `iinked: fully signed.${data.filed?.length ? ` Filed back: ${data.filed.join(', ')}.` : ' Signed copies are already filed here.'}`
                                  : `iinked status: ${data.state}.`
                              )
                              refreshPkg()
                            } catch (e: any) {
                              setActionNote(e.message)
                            } finally {
                              setSynChecking(false)
                            }
                          }}
                          className="text-xs border rounded-md px-2 py-1 bg-white hover:bg-gray-100 transition disabled:opacity-50"
                        >
                          Check status
                        </button>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-gray-400 mt-1">
                    Each send is its own iinked package — the offer first, then a fulfillment
                    or waiver later, each signed and filed separately.
                  </p>
                </div>
              )}
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                  Signers (in signing order)
                </p>
                <div className="space-y-2">
                  {synSigners.map((s, i) => (
                    <div key={i} className="flex flex-wrap gap-2">
                      <input
                        className="border p-2 rounded-md text-sm flex-1 min-w-[160px]"
                        placeholder="Full name"
                        value={s.name}
                        onChange={(e) =>
                          setSynSigners(synSigners.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                        }
                      />
                      <input
                        className="border p-2 rounded-md text-sm flex-1 min-w-[200px]"
                        placeholder="Email"
                        type="email"
                        value={s.email}
                        onChange={(e) =>
                          setSynSigners(synSigners.map((x, j) => (j === i ? { ...x, email: e.target.value } : x)))
                        }
                      />
                      <button
                        onClick={() => setSynSigners(synSigners.filter((_, j) => j !== i))}
                        className="text-xs border rounded-md px-2 py-1 text-gray-500 hover:bg-red-50 hover:text-red-700 transition"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  onClick={() => setSynSigners([...synSigners, { name: '', email: '' }])}
                  className="mt-2 text-xs border rounded-md px-2 py-1 bg-white hover:bg-gray-100 transition"
                >
                  + Add a signer
                </button>
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                  Documents to send
                </p>
                <div className="space-y-1">
                  {pkgDocs
                    .filter((d) => !d.signed && String(d.filename || '').toLowerCase().endsWith('.pdf'))
                    .map((d) => (
                      <label key={d.path} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={synPaths.includes(d.path)}
                          onChange={(e) =>
                            setSynPaths(
                              e.target.checked
                                ? [...synPaths, d.path]
                                : synPaths.filter((p) => p !== d.path)
                            )
                          }
                        />
                        {d.filename}
                      </label>
                    ))}
                  {pkgDocs.filter((d) => !d.signed).length === 0 && (
                    <p className="text-sm text-gray-400">No unsigned documents in this package.</p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  disabled={synBusy || !synSigners.length || !synPaths.length}
                  onClick={async () => {
                    setSynBusy(true)
                    try {
                      const data = await pkgAct({
                        action: 'prepare_signature',
                        id: packageId,
                        signers: synSigners,
                        paths: synPaths,
                      })
                      setSynInfo({
                        package_id: data.syngrafii_package_id,
                        state: 'draft',
                        docs: data.docs,
                        prepared_at: new Date().toISOString(),
                      })
                      if (Array.isArray(data.sends)) setSynSends(data.sends)
                      setPkgStatus('out')
                      if (data.edit_link) {
                        window.open(data.edit_link, '_blank')
                        setActionNote(
                          'iinked is open in a new tab — place the signature and initial spots, then Send inside iinked. Signed copies will file themselves back here.'
                        )
                      } else {
                        setActionNote(
                          'The package is in your iinked Drafts, but the editor link failed — open it from iinked Drafts to place the signature spots and send.'
                        )
                      }
                    } catch (e: any) {
                      setActionNote(e.message)
                    } finally {
                      setSynBusy(false)
                    }
                  }}
                  className="text-sm border px-3 py-1.5 rounded-md bg-blue-900 text-white hover:bg-blue-800 transition disabled:opacity-50"
                >
                  {synBusy ? 'Preparing…' : 'Prepare in iinked Sign →'}
                </button>
                <span className="text-xs text-gray-500">
                  Nothing is sent to signers until you send it from inside iinked.
                </span>
              </div>
            </div>
          )}
          <input ref={pkgFileRef} type="file" className="hidden" onChange={onPkgAddFile} />
        </div>

        {/* ACTIONS — preview / download / save for the active form tab */}
        <div className={`space-y-4 ${tab === 'library' || tab === 'files' ? 'hidden' : ''}`}>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={previewForm}
              disabled={generating}
              className="bg-black text-white px-5 py-3 rounded-xl hover:bg-gray-800 transition disabled:opacity-50"
            >
              {generating ? 'Building…' : `Preview ${formLabel()}`}
            </button>
            <button
              onClick={() => saveForm()}
              disabled={generating}
              className="border px-5 py-3 rounded-xl hover:bg-gray-100 transition disabled:opacity-50"
            >
              Save to package
            </button>
          </div>
          {missing.length > 0 && (
            <div className="border border-red-300 bg-red-50 rounded-md p-4">
              <p className="text-sm font-medium text-red-700">Still needed:</p>
              <ul className="list-disc pl-6 text-sm text-red-700 mt-1">
                {missing.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  onClick={previewAnyway}
                  disabled={generating}
                  className="bg-black text-white px-4 py-2 rounded-md text-sm hover:bg-gray-800 transition disabled:opacity-50"
                >
                  Preview anyway with what I have
                </button>
                <button
                  onClick={() => saveForm(true)}
                  disabled={generating}
                  className="border px-4 py-2 rounded-md text-sm hover:bg-gray-100 transition disabled:opacity-50"
                >
                  Save anyway
                </button>
              </div>
              <p className="text-xs text-red-600 mt-2">
                The PDF comes out with the missing pieces left blank, to finish right in the
                PDF.
              </p>
            </div>
          )}
          {genError && <p className="text-sm text-red-600">{genError}</p>}
          {actionNote && <p className="text-sm text-gray-700">{actionNote}</p>}
          {partialNote && <p className="text-sm text-amber-700">{partialNote}</p>}
          {results.length > 0 && (
            <div className="border border-green-300 bg-green-50 rounded-md p-4 space-y-2">
              <p className="text-sm font-medium text-green-800">
                Ready — the PDF is editable. Download it, or save it into the package.
              </p>
              {results.map((r) => (
                <a
                  key={r.filename}
                  href={r.url}
                  download={r.filename}
                  className="block text-sm text-blue-700 underline"
                >
                  Download {r.filename}
                </a>
              ))}
            </div>
          )}
          {previewUrl && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-gray-700">Preview — {previewName}</p>
              <iframe
                src={previewUrl}
                className="w-full border rounded-xl"
                style={{ height: '720px' }}
                title={previewName}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
