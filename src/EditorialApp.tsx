import { useState, useRef, useEffect, type MouseEvent, type ChangeEvent } from 'react';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $getRoot, $getSelection, $isRangeSelection, $createTextNode } from 'lexical';

// Clerk Authentication & Team Components
import { OrganizationSwitcher, UserButton, useAuth, useOrganization } from '@clerk/clerk-react';

// List Nodes and Plugins
import { ListNode, ListItemNode } from '@lexical/list';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';

import { ToolbarPlugin } from './ToolbarPlugin';
import { PageBreakNode } from './PageBreakNode';
import AutoPaginationPlugin from './AutoPaginationPlugin';
import { PageNumbersPlugin } from './PageNumbersPlugin';
import './App.css';
import { supabase } from './supabaseClient';

type StudioMode = 'music' | 'screenplay';
type RightPanelTab = 'splits' | 'voice';

interface Collaborator {
  name: string;
  role: string;
  pro: string;
  ipi: string;
  publisher: string;
  split: number;
  creditBilling: '&' | 'and';
}

function onError(error: Error) {
  console.error("Lexical Error:", error);
}

// Safely upgrade legacy string[] authors into structured Collaborator[]
function normalizeCollaborators(rawCollaborators: unknown, rawAuthors?: unknown): Collaborator[] {
  if (Array.isArray(rawCollaborators) && rawCollaborators.length > 0 && typeof rawCollaborators[0] === 'object') {
    return (rawCollaborators as Partial<Collaborator>[]).map((c) => ({
      name: c.name || 'Writer',
      role: c.role || 'Lyrics & Melody',
      pro: c.pro || 'ASCAP',
      ipi: c.ipi || '',
      publisher: c.publisher || 'Self-Published',
      split: typeof c.split === 'number' ? c.split : 0,
      creditBilling: c.creditBilling === 'and' ? 'and' : '&',
    }));
  }

  const names = Array.isArray(rawAuthors) && rawAuthors.length > 0
    ? rawAuthors.map(String)
    : ['Writer 1 (You)'];
  const baseSplit = Math.floor((100 / names.length) * 100) / 100;
  const remainder = Number((100 - baseSplit * names.length).toFixed(2));

  return names.map((name, idx) => ({
    name,
    role: 'Lyrics & Melody',
    pro: 'ASCAP',
    ipi: '',
    publisher: 'Self-Published',
    split: idx === 0 ? Number((baseSplit + remainder).toFixed(2)) : baseSplit,
    creditBilling: '&',
  }));
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Helper component to safely insert text at the active cursor position in Lexical
function InsertHelper({ textToInsert, onInserted }: { textToInsert: string | null; onInserted: () => void }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (textToInsert) {
      editor.update(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection)) {
          selection.insertNodes([$createTextNode(textToInsert)]);
        }
      });
      onInserted();
    }
  }, [textToInsert, editor, onInserted]);
  return null;
}

export default function EditorialApp() {
  // --- CLERK AUTHENTICATION CONTEXT ---
  const { userId } = useAuth();
  const { organization } = useOrganization();
  const activeOrgId = organization?.id || 'personal_workspace';

  // --- MULTI-DOCUMENT MANAGEMENT STATE ---
  const [currentDocId, setCurrentDocId] = useState<string>(() => {
    return localStorage.getItem('vh_active_doc_id') || ('doc_' + Date.now());
  });

  const [documentList, setDocumentList] = useState<{ id: string; title: string }[]>([]);

  // Fetch Team Documents from Supabase on Load / Org Switch
  useEffect(() => {
    const fetchTeamDocuments = async () => {
      if (!userId) return;
      const { data, error } = await supabase
        .from('workspace_documents')
        .select('id, title')
        .eq('org_id', activeOrgId)
        .order('updated_at', { ascending: false });

      if (error) {
        console.error("Failed to fetch documents:", error);
      }

      if (data && data.length > 0) {
        setDocumentList(data);
        if (!data.find(d => d.id === currentDocId)) {
          setCurrentDocId(data[0].id);
        }
      } else {
        const defaultId = 'doc_' + Date.now();
        setDocumentList([{ id: defaultId, title: 'Untitled Session' }]);
        setCurrentDocId(defaultId);
      }
    };
    fetchTeamDocuments();
  }, [activeOrgId, userId]);

  const loadStoredMeta = (id: string) => {
    const saved = localStorage.getItem(`vh_meta_${id}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          docName: parsed.docName || 'Untitled Session',
          orgName: parsed.orgName || organization?.name || 'Studio / Publishing Team',
          studioMode: (parsed.studioMode === 'screenplay' ? 'screenplay' : 'music') as StudioMode,
          collaborators: normalizeCollaborators(parsed.collaborators, parsed.authors),
          headerText: parsed.headerText || '',
          footerText: parsed.footerText || '',
          docStatus: parsed.docStatus || 'Draft',
          sources: Array.isArray(parsed.sources) ? parsed.sources : [],
          isrc: parsed.isrc || '',
          underlyingMaterial: parsed.underlyingMaterial || '',
          containsSamples: Boolean(parsed.containsSamples),
          noAiUsed: parsed.noAiUsed !== undefined ? Boolean(parsed.noAiUsed) : true,
          isCreditsStamped: Boolean(parsed.isCreditsStamped),
          creditsLockedAt: parsed.creditsLockedAt || '',
          sessionRefId: parsed.sessionRefId || '',
        };
      } catch (e) {
        console.error("Error parsing stored metadata:", e);
      }
    }
    return {
      docName: 'Untitled Session',
      orgName: organization?.name || 'Studio / Publishing Team',
      studioMode: 'music' as StudioMode,
      collaborators: normalizeCollaborators(null, ['Writer 1 (You)']),
      headerText: '',
      footerText: '',
      docStatus: 'Draft',
      sources: [] as string[],
      isrc: '',
      underlyingMaterial: '',
      containsSamples: false,
      noAiUsed: true,
      isCreditsStamped: false,
      creditsLockedAt: '',
      sessionRefId: '',
    };
  };

  const storedMeta = loadStoredMeta(currentDocId);

  const [activeTab, setActiveTab] = useState('media');
  const [viewState, setViewState] = useState<'editor' | 'citations'>('editor');
  const [wordCount, setWordCount] = useState(0);

  const [studioMode, setStudioMode] = useState<StudioMode>(storedMeta.studioMode);
  const [docName, setDocName] = useState(storedMeta.docName);
  const [orgName, setOrgName] = useState(storedMeta.orgName);
  const [collaborators, setCollaborators] = useState<Collaborator[]>(storedMeta.collaborators);

  const [newAuthor, setNewAuthor] = useState('');
  const [pageNumsOn, setPageNumsOn] = useState(true);

  const [isEditingHeader, setIsEditingHeader] = useState(false);
  const [headerText, setHeaderText] = useState(storedMeta.headerText);
  const [isEditingFooter, setIsEditingFooter] = useState(false);
  const [footerText, setFooterText] = useState(storedMeta.footerText);

  // --- SPLIT SHEET / CREDITS STATE ---
  const [isSplitModalOpen, setIsSplitModalOpen] = useState(false);
  const [isCreditsStamped, setIsCreditsStamped] = useState(storedMeta.isCreditsStamped);
  const [creditsLockedAt, setCreditsLockedAt] = useState(storedMeta.creditsLockedAt);
  const [sessionRefId, setSessionRefId] = useState(storedMeta.sessionRefId);
  const [isrc, setIsrc] = useState(storedMeta.isrc);
  const [underlyingMaterial, setUnderlyingMaterial] = useState(storedMeta.underlyingMaterial);
  const [containsSamples, setContainsSamples] = useState(storedMeta.containsSamples);
  const [noAiUsed, setNoAiUsed] = useState(storedMeta.noAiUsed);

  const [docStatus, setDocStatus] = useState(storedMeta.docStatus);
  const [sources, setSources] = useState<string[]>(storedMeta.sources);
  const [newSource, setNewSource] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isNotesMode, setIsNotesMode] = useState(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [lastSaved, setLastSaved] = useState<string>("Unsaved Changes");

  // --- AUTO-SAVE TRIGGER STATE ---
  const [triggerAutoSave, setTriggerAutoSave] = useState(0);

  // --- RIGHT DOCKED STUDIO PANEL (LIVE SPLITS + VOICE SCRATCHPAD) ---
  const [isRightPanelOpen, setIsRightPanelOpen] = useState(true);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('splits');

  // --- STUDIO TEMPO & VOICE SCRATCHPAD STATE ---
  const [bpm, setBpm] = useState<number>(120);
  const [tapTimes, setTapTimes] = useState<number[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [voiceClips, setVoiceClips] = useState<{ id: number; title: string; url: string; text: string }[]>(() => {
    const saved = localStorage.getItem('hv_voice_clips');
    if (saved) {
      try { return JSON.parse(saved).map((c: { id: number; title: string; url?: string; text: string }) => ({ ...c, url: c.url || '' })); } catch { return []; }
    }
    return [];
  });
  const [pendingTextInsert, setPendingTextInsert] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const transcriptionBufferRef = useRef<string>("");

  const authorNames = collaborators.map(c => c.name);
  const totalSplit = Number(collaborators.reduce((sum, c) => sum + (Number(c.split) || 0), 0).toFixed(2));
  const isSplitValid = Math.abs(totalSplit - 100) < 0.01;
  const primaryCollab = collaborators[0] || { name: 'Writer 1', split: 100 };

  const buildMetaPayload = () => ({
    docName,
    orgName,
    studioMode,
    authors: authorNames,
    collaborators,
    headerText,
    footerText,
    docStatus,
    sources,
    isrc,
    underlyingMaterial,
    containsSamples,
    noAiUsed,
    isCreditsStamped,
    creditsLockedAt,
    sessionRefId,
    bpm,
  });

  // Update local cache for immediate rendering speed
  useEffect(() => {
    localStorage.setItem(`vh_meta_${currentDocId}`, JSON.stringify(buildMetaPayload()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    docName, orgName, studioMode, collaborators, headerText, footerText,
    docStatus, sources, isrc, underlyingMaterial, containsSamples, noAiUsed,
    isCreditsStamped, creditsLockedAt, sessionRefId, bpm, currentDocId
  ]);

  // --- DATABASE SYNC LOGIC ---
  const handleSaveToDatabase = async () => {
    if (!userId) return;
    setLastSaved("Syncing to Cloud...");

    const currentContent = localStorage.getItem(`vh_content_${currentDocId}`);
    const meta = buildMetaPayload();

    const { error } = await supabase
      .from('workspace_documents')
      .upsert({
        id: currentDocId,
        org_id: activeOrgId,
        owner_id: userId,
        title: docName,
        content: currentContent ? JSON.parse(currentContent) : {},
        metadata: meta,
        status: docStatus,
        updated_at: new Date().toISOString()
      });

    if (error) {
      console.error("Database sync failed:", error);
      alert("Database sync failed. Check connection.");
      setLastSaved("Sync Failed");
    } else {
      setLastSaved(new Date().toLocaleTimeString());

      setDocumentList(prev => {
        const exists = prev.find(d => d.id === currentDocId);
        if (exists) return prev.map(d => d.id === currentDocId ? { ...d, title: docName } : d);
        return [{ id: currentDocId, title: docName }, ...prev];
      });
    }
  };

  // --- AUTO-SAVE DEBOUNCE EFFECT ---
  useEffect(() => {
    if (triggerAutoSave === 0) return;

    const autoSaveTimer = setTimeout(() => {
      handleSaveToDatabase();
    }, 3000);

    return () => clearTimeout(autoSaveTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerAutoSave]);

  const handleSwitchDocument = async (newId: string) => {
    setCurrentDocId(newId);
    localStorage.setItem('vh_active_doc_id', newId);

    const { data } = await supabase.from('workspace_documents').select('*').eq('id', newId).single();

    if (data) {
      if (data.content) localStorage.setItem(`vh_content_${newId}`, JSON.stringify(data.content));
      if (data.metadata) {
        localStorage.setItem(`vh_meta_${newId}`, JSON.stringify(data.metadata));
        setDocName(data.metadata.docName || data.title);
        setOrgName(data.metadata.orgName || 'Studio / Publishing Team');
        setCollaborators(normalizeCollaborators(data.metadata.collaborators, data.metadata.authors));
        setStudioMode(data.metadata.studioMode === 'screenplay' ? 'screenplay' : 'music');
        setHeaderText(data.metadata.headerText || '');
        setFooterText(data.metadata.footerText || '');
        setDocStatus(data.metadata.docStatus || 'Draft');
        setSources(data.metadata.sources || []);
      }
    }
    window.location.reload();
  };

  const handleNewDocument = () => {
    const newId = 'doc_' + Date.now();
    const defaultPrompt = studioMode === 'music' ? 'Untitled Song' : 'Untitled Script';
    const newTitle = prompt("Enter new session title:", defaultPrompt);
    if (!newTitle || !newTitle.trim()) return;

    setDocumentList([{ id: newId, title: newTitle.trim() }, ...documentList]);
    const initialNewMeta = {
      docName: newTitle.trim(),
      orgName: organization?.name || 'Studio / Publishing Team',
      studioMode,
      authors: ['Writer 1 (You)'],
      collaborators: normalizeCollaborators(null, ['Writer 1 (You)']),
      headerText: '',
      footerText: '',
      docStatus: 'Draft',
      sources: [],
      isrc: '',
      underlyingMaterial: '',
      containsSamples: false,
      noAiUsed: true,
      isCreditsStamped: false,
      creditsLockedAt: '',
      sessionRefId: '',
    };

    localStorage.setItem(`vh_meta_${newId}`, JSON.stringify(initialNewMeta));
    localStorage.setItem(`vh_content_${newId}`, '');

    setCurrentDocId(newId);
    localStorage.setItem('vh_active_doc_id', newId);
    window.location.reload();
  };

  const handleDeleteDocument = async (idToDelete: string, e: MouseEvent) => {
    e.stopPropagation();
    if (confirm("Are you sure you want to permanently delete this session from the team cloud?")) {
      const { error } = await supabase.from('workspace_documents').delete().eq('id', idToDelete);

      if (!error) {
        const updatedList = documentList.filter(d => d.id !== idToDelete);
        setDocumentList(updatedList);
        localStorage.removeItem(`vh_meta_${idToDelete}`);
        localStorage.removeItem(`vh_content_${idToDelete}`);

        if (idToDelete === currentDocId && updatedList.length > 0) {
          handleSwitchDocument(updatedList[0].id);
        } else if (updatedList.length === 0) {
          handleNewDocument();
        }
      }
    }
  };

  const handleLibraryRename = (idToRename: string, e: MouseEvent) => {
    e.stopPropagation();
    const doc = documentList.find(d => d.id === idToRename);
    const newTitle = prompt("Enter new session title:", doc?.title || "Untitled Session");
    if (newTitle && newTitle.trim()) {
      setDocumentList(documentList.map(d => d.id === idToRename ? { ...d, title: newTitle.trim() } : d));
      if (idToRename === currentDocId) setDocName(newTitle.trim());
    }
  };

  const savedEditorState = localStorage.getItem(`vh_content_${currentDocId}`);

  const initialConfig = {
    namespace: 'ProvenantStudioWorkspace',
    nodes: [PageBreakNode, ListNode, ListItemNode],
    editorState: savedEditorState ? savedEditorState : undefined,
    theme: {
      text: {
        bold: 'editor-text-bold',
        italic: 'editor-text-italic',
        underline: 'editor-text-underline',
        superscript: 'editor-text-superscript',
        subscript: 'editor-text-subscript',
      },
      list: {
        ul: 'editor-list-ul',
        ol: 'editor-list-ol',
        listitem: 'editor-listitem',
        nested: {
          listitem: 'editor-nested-listitem',
        },
        olDepth: [
          'editor-list-ol-1',
          'editor-list-ol-2',
          'editor-list-ol-3',
          'editor-list-ol-4',
          'editor-list-ol-5',
        ],
      },
    },
    onError,
  };

  // --- COLLABORATOR MANAGEMENT ---
  const handleAddAuthor = () => {
    const trimmed = newAuthor.trim();
    if (!trimmed) return;
    if (collaborators.some(c => c.name.toLowerCase() === trimmed.toLowerCase())) {
      return alert("This collaborator has already been added.");
    }
    const nextList: Collaborator[] = [
      ...collaborators,
      {
        name: trimmed,
        role: studioMode === 'music' ? 'Co-Writer' : 'Written by',
        pro: 'ASCAP',
        ipi: '',
        publisher: 'Self-Published',
        split: 0,
        creditBilling: '&',
      },
    ];
    setCollaborators(nextList);
    setNewAuthor('');
  };

  const handleQuickAddCollaborator = () => {
    setCollaborators(prev => [
      ...prev,
      {
        name: `Co-Writer ${prev.length + 1}`,
        role: studioMode === 'music' ? 'Beat & Chorus' : 'Written by',
        pro: 'BMI',
        ipi: '',
        publisher: 'Self-Published',
        split: 0,
        creditBilling: '&',
      },
    ]);
  };

  const handleRemoveAuthor = (index: number) => {
    if (collaborators.length <= 1) return alert("At least one collaborator is required.");
    setCollaborators(collaborators.filter((_, i) => i !== index));
  };

  const handleUpdateCollaborator = <K extends keyof Collaborator>(index: number, field: K, value: Collaborator[K]) => {
    setCollaborators(prev => prev.map((c, idx) => idx === index ? { ...c, [field]: value } : c));
  };

  const handleSplitEvenly = () => {
    if (collaborators.length === 0) return;
    const base = Math.floor((100 / collaborators.length) * 100) / 100;
    const remainder = Number((100 - base * collaborators.length).toFixed(2));
    setCollaborators(prev =>
      prev.map((c, idx) => ({
        ...c,
        split: idx === 0 ? Number((base + remainder).toFixed(2)) : base,
      }))
    );
  };

  const handleTabSwitch = (tab: string) => {
    setActiveTab(tab);
    if (tab === 'editorial') setViewState('editor');
  };

  const ensureSessionRefId = () => {
    if (sessionRefId) return sessionRefId;
    const uniqueHash = Math.random().toString(36).substring(2, 10).toUpperCase();
    const generated = `PS-${new Date().getFullYear()}-${uniqueHash}`;
    setSessionRefId(generated);
    return generated;
  };

  const handleStampCredits = () => {
    if (!isSplitValid) {
      alert(`Splits currently total ${totalSplit}%. Adjust splits to equal 100% before locking credits.`);
      return;
    }
    ensureSessionRefId();
    setCreditsLockedAt(new Date().toLocaleString());
    setIsCreditsStamped(true);
    setDocStatus('Credits Locked');
    setTriggerAutoSave(prev => prev + 1);
  };

  // Generate clean printable PDF Split Sheet or Screenplay Credit Sheet
  const handleExportSplitSheetPDF = () => {
    if (!isSplitValid) {
      alert(`Splits currently total ${totalSplit}%. Please adjust collaborator shares to equal 100% before exporting.`);
      return;
    }

    const refId = ensureSessionRefId();
    const exportDate = new Date().toLocaleDateString();
    const isMusic = studioMode === 'music';
    const docTitleLabel = isMusic ? 'SONGWRITING SPLIT SHEET & SESSION CREDITS' : 'SCREENPLAY CO-WRITER CREDIT & COLLABORATION SHEET';

    const rowsHtml = collaborators.map((c) => {
      if (isMusic) {
        const ascapWriter = (c.split * 0.5).toFixed(2);
        const ascapPub = (c.split * 0.5).toFixed(2);
        const bmiWriter = c.split.toFixed(2);
        const bmiPub = c.split.toFixed(2);
        return `
          <tr>
            <td><strong>${escapeHtml(c.name)}</strong></td>
            <td>${escapeHtml(c.role)}</td>
            <td>${escapeHtml(c.pro)}</td>
            <td>${escapeHtml(c.ipi || '—')}</td>
            <td>${escapeHtml(c.publisher || 'Self-Published')}</td>
            <td style="text-align:right;font-weight:700;">${c.split.toFixed(2)}%</td>
            <td style="font-size:11px;color:#475569;">ASCAP: ${ascapWriter}% W / ${ascapPub}% P<br/>BMI: ${bmiWriter}% W / ${bmiPub}% P</td>
          </tr>
        `;
      }
      return `
        <tr>
          <td><strong>${escapeHtml(c.name)}</strong></td>
          <td>${escapeHtml(c.role)}</td>
          <td>${c.creditBilling === '&' ? '"&" (Writing Team)' : '"and" (Separate Draft)'}</td>
          <td style="text-align:right;font-weight:700;">${c.split.toFixed(2)}%</td>
        </tr>
      `;
    }).join('');

    const signaturesHtml = collaborators.map((c) => `
      <div class="sig-box">
        <div class="sig-line"></div>
        <div class="sig-meta"><strong>${escapeHtml(c.name)}</strong> (${c.split.toFixed(2)}%) &nbsp;|&nbsp; Date: _______________</div>
      </div>
    `).join('');

    const printWindow = window.open('', '_blank', 'width=900,height=1050');
    if (!printWindow) {
      alert("Pop-up blocked. Please allow pop-ups for this site to export the PDF.");
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>${escapeHtml(docName)} — ${isMusic ? 'Split Sheet' : 'Credit Sheet'}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 40px; line-height: 1.5; }
          .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 24px; }
          .brand { font-weight: 900; font-size: 18px; letter-spacing: -0.5px; }
          .brand span { color: #2563eb; }
          .doc-type { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #475569; margin-top: 4px; }
          .meta-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 18px; margin-bottom: 24px; font-size: 13px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px; }
          th { background: #0f172a; color: #fff; text-align: left; padding: 9px 10px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; }
          td { border-bottom: 1px solid #e2e8f0; padding: 10px; vertical-align: top; }
          .note-box { background: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; padding: 12px 16px; font-size: 12px; margin-bottom: 24px; color: #14532d; }
          .sig-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 28px 32px; margin-top: 32px; }
          .sig-line { border-bottom: 1px solid #0f172a; height: 28px; margin-bottom: 6px; }
          .sig-meta { font-size: 12px; color: #334155; }
          .footer { margin-top: 48px; padding-top: 12px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
          @media print { body { margin: 20px; } }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <div class="brand">PROVEN<span>ANT</span> STUDIO</div>
            <div class="doc-type">${docTitleLabel}</div>
          </div>
          <div style="text-align:right;font-size:12px;color:#475569;">
            <div><strong>Session ID:</strong> ${escapeHtml(refId)}</div>
            <div><strong>Date:</strong> ${exportDate}</div>
          </div>
        </div>

        <div class="meta-grid">
          <div><strong>Project Title:</strong> ${escapeHtml(docName)}</div>
          <div><strong>Team / Studio:</strong> ${escapeHtml(orgName)}</div>
          ${isMusic
            ? `<div><strong>Tempo:</strong> ${bpm} BPM</div><div><strong>ISRC:</strong> ${escapeHtml(isrc || 'Pending Assignment')}</div>`
            : `<div><strong>Draft Status:</strong> ${escapeHtml(docStatus)}</div><div><strong>Underlying Material:</strong> ${escapeHtml(underlyingMaterial || 'Original Work')}</div>`
          }
          <div><strong>Clearance:</strong> ${isMusic ? (containsSamples ? 'Contains Samples / Interpolations' : 'Original — No Samples Declared') : 'Original Script Collaboration'}</div>
          <div><strong>Authorship Declaration:</strong> ${noAiUsed ? '100% Human-Written (No Generative AI Declared)' : 'Assisted / Hybrid Draft'}</div>
        </div>

        <table>
          <thead>
            <tr>
              ${isMusic
                ? '<th>Legal Name</th><th>Role</th><th>PRO</th><th>IPI / CAE #</th><th>Publisher</th><th style="text-align:right;">Split %</th><th>PRO Portal Guide</th>'
                : '<th>Legal Name</th><th>Credit Role</th><th>Billing</th><th style="text-align:right;">Ownership %</th>'
              }
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        ${isMusic ? `
          <div class="note-box">
            <strong>PRO Registration Reference:</strong> ASCAP registers compositions on a <strong>100% total scale</strong> (50% Writer / 50% Publisher), while BMI registers on a <strong>200% total scale</strong> (100% Writer / 100% Publisher). Use the right-hand column above when entering shares into each writer's PRO portal and The MLC.
          </div>
        ` : `
          <div class="note-box">
            <strong>Billing Reference:</strong> An ampersand (<strong>&amp;</strong>) designates writers who collaborated as a team on the same draft, whereas <strong>and</strong> designates writers who worked separately on sequential drafts.
          </div>
        `}

        <p style="font-size:12px;color:#334155;">
          By signing below, the undersigned contributors confirm that the ownership percentages, roles, and clearance declarations listed above accurately reflect their agreed contributions to <strong>${escapeHtml(docName)}</strong>.
        </p>

        <div class="sig-grid">
          ${signaturesHtml}
        </div>

        <div class="footer">
          <span>Created &amp; Credits Logged in Provenant Studio — provenantforensics.com</span>
          <span>Session Ref: ${escapeHtml(refId)}</span>
        </div>

        <script>
          window.onload = function() { window.print(); };
        </script>
      </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleRename = () => {
    const newName = prompt("Enter new session title:", docName);
    if (newName && newName.trim()) setDocName(newName.trim());
  };

  const handleAddSource = () => {
    if (newSource.trim()) {
      setSources([...sources, newSource.trim()]);
      setNewSource('');
    }
  };

  const handleRemoveSource = (index: number) => {
    setSources(sources.filter((_, i) => i !== index));
  };

  // --- TAP TEMPO LOGIC ---
  const handleTapTempo = () => {
    const now = Date.now();
    const updatedTaps = [...tapTimes, now];
    if (updatedTaps.length > 4) updatedTaps.shift();
    setTapTimes(updatedTaps);
    if (updatedTaps.length > 1) {
      const intervals: number[] = [];
      for (let i = 1; i < updatedTaps.length; i++) intervals.push(updatedTaps[i] - updatedTaps[i - 1]);
      const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const calculatedBpm = Math.round(60000 / avgInterval);
      if (calculatedBpm >= 40 && calculatedBpm <= 240) setBpm(calculatedBpm);
    }
  };

  // --- VOICE SCRATCHPAD RECORDING LOGIC ---
  const toggleRecordingSession = async () => {
    const SpeechRecognition = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!isRecording) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mediaRecorder = new MediaRecorder(stream);
        mediaRecorderRef.current = mediaRecorder;
        audioChunksRef.current = [];
        transcriptionBufferRef.current = "";

        mediaRecorder.ondataavailable = (event) => {
          if (event.data.size > 0) audioChunksRef.current.push(event.data);
        };

        mediaRecorder.onstop = () => {
          const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const audioUrl = URL.createObjectURL(audioBlob);
          const transcriptText = transcriptionBufferRef.current.trim() || "New vocal memo captured. Add melody notes or lyrics here...";

          const newClip = {
            id: Date.now(),
            title: `Voice Take - ${new Date().toLocaleTimeString()}`,
            url: audioUrl,
            text: transcriptText
          };

          const updatedClips = [newClip, ...voiceClips];
          setVoiceClips(updatedClips);
          localStorage.setItem('hv_voice_clips', JSON.stringify(updatedClips));
        };

        mediaRecorder.start();
        if (SpeechRecognition) {
          const recognition = new SpeechRecognition();
          recognition.continuous = true;
          recognition.interimResults = false;
          recognition.lang = 'en-US';
          recognition.onresult = (event: any) => {
            for (let i = event.resultIndex; i < event.results.length; ++i) {
              if (event.results[i].isFinal) transcriptionBufferRef.current += event.results[i][0].transcript + ' ';
            }
          };
          recognition.start();
        }
        setIsRecording(true);
      } catch {
        alert("Microphone access denied or unavailable.");
      }
    } else {
      if (mediaRecorderRef.current) mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const handleAudioFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const audioUrl = URL.createObjectURL(file);
    const newClip = {
      id: Date.now(),
      title: file.name,
      url: audioUrl,
      text: "Imported beat or vocal take. Add hook notes or lyric cues here..."
    };
    const updatedClips = [newClip, ...voiceClips];
    setVoiceClips(updatedClips);
    localStorage.setItem('hv_voice_clips', JSON.stringify(updatedClips));
    e.target.value = '';
  };

  const deleteVoiceClip = (id: number) => {
    const updated = voiceClips.filter(c => c.id !== id);
    setVoiceClips(updated);
    localStorage.setItem('hv_voice_clips', JSON.stringify(updated));
  };

  const updateVoiceClipText = (id: number, text: string) => {
    const updated = voiceClips.map(c => c.id === id ? { ...c, text } : c);
    setVoiceClips(updated);
    localStorage.setItem('hv_voice_clips', JSON.stringify(updated));
  };

  const saveRecordedClipLocalFile = (clipId: number) => {
    const target = voiceClips.find(c => c.id === clipId);
    if (!target || !target.url) return;
    const downloadLink = document.createElement('a');
    downloadLink.href = target.url;
    downloadLink.download = target.title.replace(/[^a-z0-9]/gi, '_').toLowerCase() + ".webm";
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
  };

  return (
    <LexicalComposer initialConfig={initialConfig}>
      <InsertHelper textToInsert={pendingTextInsert} onInserted={() => setPendingTextInsert(null)} />
      <style>{`
        .editor-input ul, 
        .editor-input .editor-list-ul {
          display: block !important;
          list-style-type: disc !important;
          padding-left: 40px !important;
          margin-top: 10px !important;
          margin-bottom: 10px !important;
        }
        .editor-input ol, 
        .editor-input .editor-list-ol {
          display: block !important;
          list-style-type: decimal !important;
          padding-left: 40px !important;
          margin-top: 10px !important;
          margin-bottom: 10px !important;
        }
        .editor-input li, 
        .editor-input .editor-listitem {
          display: list-item !important;
          list-style-position: inside !important;
          color: #000000 !important;
        }
        .editor-input li::marker,
        .editor-input .editor-listitem::marker {
          color: #000000 !important;
          font-weight: bold !important;
        }
        .editor-input ul ul { list-style-type: circle !important; }
        .editor-input ol ol { list-style-type: lower-alpha !important; }

        /* Right Studio Panel (Live Split Sheet Preview + Voice Scratchpad) */
        .scratchpad-sidebar {
          width: 360px;
          min-width: 360px;
          background: #0f172a;
          border-left: 1px solid rgba(148, 163, 184, 0.16);
          color: #f1f5f9;
          display: flex;
          flex-direction: column;
          height: 100%;
          transition: margin-right 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          position: relative;
          z-index: 80;
        }
        .scratchpad-sidebar.closed { margin-right: -360px; }
        .scratchpad-toggle-handle {
          position: absolute; left: -36px; top: 50%; transform: translateY(-50%); width: 36px; height: 76px;
          background: #0f172a; border: 1px solid rgba(148, 163, 184, 0.2); border-right: none;
          border-radius: 10px 0 0 10px; display: flex; align-items: center; justify-content: center;
          cursor: pointer; color: #f1f5f9; box-shadow: -4px 0 15px rgba(0,0,0,0.2); z-index: 100;
        }
        .scratchpad-toggle-handle:hover { color: #38bdf8; }

        .studio-split-card {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(148, 163, 184, 0.16);
          border-radius: 10px;
          padding: 12px 14px;
          transition: border-color 0.15s ease;
        }
        .studio-split-card:hover {
          border-color: rgba(56, 189, 248, 0.45);
        }
      `}</style>

      {/* Quick Access Top Bar */}
      <div className="quick-access" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px', padding: '10px 20px', width: '100%', background: '#0f172a', borderBottom: '1px solid #1e293b' }}>
        
        {/* Clerk Organizations & Home Row */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
          <div style={{ cursor: 'pointer', fontSize: '18px' }} title="Exit Studio" onClick={() => window.location.href = 'index.html'}>🏠</div>
          
          <div style={{ background: '#1e293b', borderRadius: '6px', padding: '2px 8px', border: '1px solid #475569' }}>
            <OrganizationSwitcher 
              hidePersonal={false}
              afterCreateOrganizationUrl="/Editorial-writingpad.html"
              afterLeaveOrganizationUrl="/Editorial-writingpad.html"
              afterSelectOrganizationUrl="/Editorial-writingpad.html"
              appearance={{
                elements: {
                  organizationSwitcherTrigger: { color: '#f8fafc' },
                  organizationSwitcherTriggerIcon: { color: '#38bdf8' }
                }
              }}
            />
          </div>
        </div>
        
        {/* Document Switcher & New Session controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <select 
            value={currentDocId} 
            onChange={(e) => handleSwitchDocument(e.target.value)}
            style={{ background: '#1e293b', color: '#38bdf8', border: '1px solid #475569', padding: '3px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 'bold', outline: 'none', maxWidth: '135px' }}
            title="Switch Active Session"
          >
            {documentList.map((doc) => (
              <option key={doc.id} value={doc.id}>📄 {doc.title}</option>
            ))}
          </select>
          <button 
            onClick={handleNewDocument}
            style={{ background: 'var(--brand-accent)', color: 'var(--brand-dark)', border: 'none', padding: '3px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: '800', cursor: 'pointer' }}
            title="Create New Session"
          >
            + New
          </button>
          <button 
            onClick={() => setIsLibraryOpen(true)}
            style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '3px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: '800', cursor: 'pointer' }}
            title="Manage All Sessions"
          >
            📂 Library
          </button>
        </div>

        {/* Studio Mode Toggle (Music vs Screenplay) */}
        <div style={{ display: 'flex', background: '#1e293b', border: '1px solid #475569', borderRadius: '50px', padding: '2px' }}>
          <button
            type="button"
            onClick={() => setStudioMode('music')}
            style={{
              background: studioMode === 'music' ? '#3b82f6' : 'transparent',
              color: studioMode === 'music' ? '#fff' : '#94a3b8',
              border: 'none', borderRadius: '50px', padding: '2px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer'
            }}
          >
            🎵 Music
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('screenplay')}
            style={{
              background: studioMode === 'screenplay' ? '#3b82f6' : 'transparent',
              color: studioMode === 'screenplay' ? '#fff' : '#94a3b8',
              border: 'none', borderRadius: '50px', padding: '2px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer'
            }}
          >
            🎬 Screenplay
          </button>
        </div>

        {/* Live Split Percentage Pill */}
        <button
          type="button"
          onClick={() => { setIsRightPanelOpen(true); setRightPanelTab('splits'); }}
          title="Open Live Split Sheet Preview"
          style={{
            background: isSplitValid ? 'var(--brand-accent)' : '#f59e0b',
            padding: '3px 10px', borderRadius: '50px', fontWeight: 800, fontSize: '11px',
            color: 'var(--brand-dark)', border: 'none', cursor: 'pointer'
          }}
        >
          Splits: {totalSplit}%
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ fontSize: '11px', color: '#94a3b8' }}>Status:</span>
          <select 
            value={docStatus} 
            onChange={(e) => setDocStatus(e.target.value)} 
            style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', outline: 'none' }}
          >
            <option value="Draft">📝 Draft</option>
            <option value="Co-Write Session">🤝 Co-Write Session</option>
            <option value="Credits Locked">🔒 Credits Locked</option>
            <option value="Final">✅ Final</option>
          </select>
        </div>
        
        <div className="header-authors-wrapper">
          <input 
            type="text"
            value={docName}
            onChange={(e) => setDocName(e.target.value)}
            placeholder="Title..."
            style={{
              background: 'transparent', border: '1px solid transparent', color: '#38bdf8', fontWeight: 'bold',
              fontSize: '12px', borderRadius: '4px', padding: '2px 6px', outline: 'none', width: '130px'
            }}
            onFocus={(e) => e.target.style.borderColor = '#38bdf8'}
            onBlur={(e) => e.target.style.borderColor = 'transparent'}
            title="Session Title"
          />

          <span style={{ color: '#64748b', fontSize: '12px' }}>|</span>

          <input 
            type="text"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            placeholder="Studio / Team..."
            style={{
              background: 'rgba(255, 255, 255, 0.05)', border: '1px solid #475569', color: '#f8fafc',
              fontWeight: 'bold', fontSize: '12px', borderRadius: '4px', padding: '2px 6px', outline: 'none', width: '145px'
            }}
            title="Studio, Publisher, or Production Team"
          />

          <span style={{ color: '#64748b', fontSize: '12px' }}>|</span>

          <div className="author-list">
            {collaborators.map((collab, idx) => (
              <div key={idx} className="author-tag" title={`${collab.role} (${collab.split}%)`}>
                👤 {collab.name} ({collab.split}%)
                <span className="author-remove" onClick={() => handleRemoveAuthor(idx)}>×</span>
              </div>
            ))}
          </div>

          <div className="author-input-row">
            <input 
              type="text" 
              className="author-input" 
              placeholder="+ Co-writer..." 
              value={newAuthor}
              onChange={(e) => setNewAuthor(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddAuthor()}
            />
            <button className="author-add-btn" onClick={handleAddAuthor}>Add</button>
          </div>

          <button 
            onClick={handleSaveToDatabase}
            style={{
              background: '#00b894', border: 'none', color: '#0f172a', fontWeight: 'bold', fontSize: '10px',
              padding: '4px 12px', borderRadius: '4px', cursor: 'pointer', marginLeft: '10px', boxShadow: '0 2px 4px rgba(0,184,148,0.3)'
            }}
          >
            💾 Save to Cloud
          </button>
        </div>

        {/* Billing & Clerk User Button */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '15px' }}>
          <a 
            href="https://billing.stripe.com/p/login/cNifZh11Z4BC00PcV4gYU00" 
            target="_blank" 
            rel="noreferrer"
            style={{ 
              color: '#f8fafc', 
              fontSize: '11px', 
              textDecoration: 'none', 
              fontWeight: 'bold',
              border: '1px solid #475569',
              padding: '4px 10px',
              borderRadius: '6px',
              background: '#1e293b'
            }}
          >
            💳 Manage Billing
          </a>
          <UserButton afterSignOutUrl="https://provenantforensics.com" />
        </div>
      </div>

      <div className="tabs">
        <div className={`tab ${activeTab === 'file' ? 'active' : ''}`} onClick={() => handleTabSwitch('file')}>File</div>
        <div className={`tab ${activeTab === 'home' ? 'active' : ''}`} onClick={() => handleTabSwitch('home')}>Home</div>
        <div className={`tab ${activeTab === 'media' ? 'active' : ''}`} onClick={() => handleTabSwitch('media')}>Media &amp; Scene</div>
        <div className={`tab ${activeTab === 'layout' ? 'active' : ''}`} onClick={() => handleTabSwitch('layout')}>Layout &amp; Insert</div>
        <div className={`tab ${activeTab === 'references' ? 'active' : ''}`} onClick={() => handleTabSwitch('references')}>References &amp; Tools</div>
        <div className={`tab ${activeTab === 'editorial' ? 'active' : ''}`} onClick={() => handleTabSwitch('editorial')} style={{ background: '#3b82f6', color: 'white' }}>Session Notes</div>
      </div>

      <ToolbarPlugin 
        activeTab={activeTab} 
        onOpenHFModal={(type) => {
          if (type === 'header') setIsEditingHeader((prev) => !prev);
          else if (type === 'footer') setIsEditingFooter((prev) => !prev);
        }}
        onTogglePageNums={() => setPageNumsOn(!pageNumsOn)}
        pageNumsOn={pageNumsOn}
        onToggleCitations={() => setViewState(viewState === 'citations' ? 'editor' : 'citations')}
        onToggleForensics={() => setIsSplitModalOpen(true)}
        onRename={handleRename}
        docName={docName}
        setDocName={setDocName}
        authors={authorNames}
        headerText={headerText}
        footerText={footerText}
        isBadgeAdded={isCreditsStamped}
        badgeTimestamp={creditsLockedAt}
        integrityScore={totalSplit}
      />

      {/* --- MEDIA & SCENE RIBBON TAB --- */}
      {activeTab === 'media' && (
        <div className="ribbon-content active">
          <div className="group" style={{ opacity: studioMode === 'screenplay' ? 1 : 0.85 }}>
            <div className="btn-row">
              <button type="button" className="btn-ribbon btn-big" onClick={() => setPendingTextInsert('\nINT. / EXT. [LOCATION] - DAY\n')}><span>🎬</span>Slugline</button>
              <button type="button" className="btn-ribbon btn-big" onClick={() => setPendingTextInsert('\nCHARACTER NAME\n')}><span>👤</span>Character</button>
              <button type="button" className="btn-ribbon btn-big" onClick={() => setPendingTextInsert('\n(parenthetical)\n')}><span>💬</span>Action/Parenthetical</button>
            </div>
            <div className="group-label">Screenwriting Breakdowns</div>
          </div>
          <div className="group" style={{ opacity: studioMode === 'music' ? 1 : 0.85 }}>
            <div className="btn-row">
              <button type="button" className="btn-ribbon btn-big" onClick={() => setPendingTextInsert('\n[Verse 1]\n')}><span>🎵</span>Verse</button>
              <button type="button" className="btn-ribbon btn-big" onClick={() => setPendingTextInsert('\n[Chorus]\n')}><span>🎤</span>Chorus</button>
              <button type="button" className="btn-ribbon btn-big" onClick={() => setPendingTextInsert('\n[Bridge]\n')}><span>🎸</span>Bridge</button>
            </div>
            <div className="group-label">Song Structure Tags</div>
          </div>
          <div className="group">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <input type="number" value={bpm} onChange={(e) => setBpm(Number(e.target.value))} min="40" max="240" style={{ width: '55px', textAlign: 'center', fontWeight: 'bold' }} />
                <span style={{ fontSize: '11px', fontWeight: 'bold' }}>BPM</span>
              </div>
              <button type="button" className="action-btn" style={{ padding: '4px 10px', fontSize: '10px' }} onClick={handleTapTempo}>Tap Tempo</button>
            </div>
            <div className="group-label">Tempo &amp; Rhythm Tracker</div>
          </div>
        </div>
      )}

      {activeTab === 'editorial' && (
        <div className="ribbon-content active">
          <div className="group">
            <div className="btn-row">
              <button type="button" className="btn-ribbon btn-big" onClick={() => setIsSidebarOpen(!isSidebarOpen)}><span>📖</span>Reference Notes</button>
              <button type="button" className="btn-ribbon btn-big" onClick={() => setIsNotesMode(!isNotesMode)} style={{ color: isNotesMode ? '#00b894' : 'inherit' }}>
                <span>💬</span>Co-Writer Notes: {isNotesMode ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="group-label">Studio Collaboration</div>
          </div>
        </div>
      )}

      {/* Floating Split / Credit Sheet Trigger (only shown if right panel is collapsed) */}
      {viewState === 'editor' && !isRightPanelOpen && (
        <div className="badge-trigger" id="floating-badge-trigger" style={{ right: '40px' }}>
          <button 
            className="action-btn" 
            onClick={() => setIsSplitModalOpen(true)}
            style={{ padding: '10px 20px', fontSize: '11px' }}
          >
            {studioMode === 'music' ? '📄 Export Split Sheet' : '🎬 Export Credit Sheet'}
          </button>
        </div>
      )}

      <div className="app-split-container" style={{ display: 'flex', flexGrow: 1, overflow: 'hidden', width: '100%', position: 'relative' }}>
        <div className="workspace" style={{ flexGrow: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 0' }}>

          {viewState === 'citations' && (
            <div className="custom-view-container" style={{ fontFamily: 'system-ui, sans-serif', lineHeight: '1.6' }}>
              <button onClick={() => setViewState('editor')} style={{ float: 'right', cursor: 'pointer', background: 'none', border: 'none', fontWeight: 'bold' }}>✖ Close</button>
              <h2 style={{ textAlign: 'center' }}>Provenant Studio Registration Quick-Guide</h2>
              <hr style={{ margin: '15px 0' }} />
              <h3>Music PRO Split Registration (ASCAP vs. BMI)</h3>
              <p style={{ marginTop: '8px', marginBottom: '16px', fontSize: '14px' }}>
                ASCAP registers songs on a <strong>100% total scale</strong> (50% Writer / 50% Publisher), while BMI registers on a <strong>200% total scale</strong> (100% Writer / 100% Publisher). Use the <strong>Live Split Sheet Preview</strong> panel to edit shares and export both portals' exact numbers in one click.
              </p>
              <h3>Screenplay Credit Billing</h3>
              <p style={{ marginTop: '8px', marginBottom: '16px', fontSize: '14px' }}>
                Use <strong>&amp;</strong> between co-writers working together as a team on the same draft, and <strong>and</strong> between writers working separately on sequential drafts.
              </p>
            </div>
          )}

          {viewState === 'editor' && (
            <>
              <div 
                className="paper-wrapper document-page"
                onClick={() => {
                  if (isEditingHeader) setIsEditingHeader(false);
                  if (isEditingFooter) setIsEditingFooter(false);
                }}
              >
                <div className="editor-container" style={{ position: 'relative' }}>
                  
                  {/* Header Container */}
                  <div 
                    className="document-header"
                    style={{ position: 'absolute', top: '0.4in', left: '1in', right: '1in', zIndex: 10 }}
                    onClick={(e) => { e.stopPropagation(); setIsEditingHeader(true); }}
                  >
                    {isEditingHeader ? (
                      <input
                        type="text"
                        autoFocus
                        placeholder="Type header here..."
                        value={headerText}
                        onChange={(e) => setHeaderText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') setIsEditingHeader(false); }}
                        className="header-input"
                      />
                    ) : (
                      <div className="header-display" style={{ color: '#0f172a', fontWeight: 500, minHeight: '20px' }}>
                        {headerText || '\u00A0'}
                      </div>
                    )}
                  </div>

                  <RichTextPlugin
                    contentEditable={
                      <ContentEditable 
                        className="editor-input" 
                        style={{ 
                          minHeight: '800px', 
                          height: '100%',
                          outline: 'none',
                          cursor: 'text',
                          paddingTop: '1.3in',     
                          paddingBottom: '1.6in',
                          color: isNotesMode ? '#065f46' : '#000000',
                          backgroundColor: isNotesMode ? '#f0fdf4' : 'transparent'
                        }} 
                      />
                    }
                    placeholder={
                      <div style={{ position: 'absolute', top: '1.3in', left: '1in', color: '#64748b', pointerEvents: 'none', fontSize: '14px' }}>
                        {studioMode === 'music'
                          ? 'Write lyrics, chorus hooks, or co-write notes here...'
                          : 'Draft screenplay scenes, sluglines, and dialogue here...'}
                      </div>
                    }
                    ErrorBoundary={LexicalErrorBoundary}
                  />

                  {/* Session Credits Stamp Positioned Above Footer */}
                  {isCreditsStamped && (
                    <div style={{
                      position: 'absolute',
                      bottom: '1.15in',
                      left: '1in',
                      right: '1in',
                      zIndex: 15,
                      padding: '10px 14px',
                      background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
                      border: '1.5px solid #3b82f6',
                      borderRadius: '6px',
                      boxShadow: '0 2px 4px rgba(0, 0, 0, 0.04)',
                      fontFamily: 'system-ui, sans-serif'
                    }}>
                      <button 
                        onClick={() => setIsCreditsStamped(false)}
                        title="Remove credits stamp from page"
                        style={{ position: 'absolute', top: '6px', right: '8px', background: 'none', border: 'none', color: '#1e3a8a', fontSize: '14px', fontWeight: 'bold', cursor: 'pointer' }}
                      >
                        ✕
                      </button>

                      <div style={{ paddingRight: '18px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 800, fontSize: '11px', color: '#1e3a8a', letterSpacing: '0.5px', textTransform: 'uppercase' }}>
                            {orgName || 'Provenant Studio'} — {studioMode === 'music' ? `Song Split Credits (${bpm} BPM)` : 'Screenplay Credit Log'}
                          </span>
                          <span style={{ fontSize: '10px', fontWeight: 700, background: '#dbeafe', color: '#1d4ed8', padding: '2px 8px', borderRadius: '10px' }}>
                            Total Split: {totalSplit}%
                          </span>
                        </div>

                        <hr style={{ border: 'none', borderTop: '1px solid #93c5fd', opacity: 0.6, margin: '5px 0' }} />

                        <div style={{ fontSize: '11px', color: '#1e293b', marginTop: '2px' }}>
                          <strong>Credits:</strong>{' '}
                          {collaborators.map((c) => `${c.name} (${c.role} • ${c.split}%${studioMode === 'music' && c.pro ? ` • ${c.pro}` : ''})`).join(' | ')}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '10px', background: 'rgba(59, 130, 246, 0.08)', padding: '5px 8px', borderRadius: '4px', color: '#1e3a8a' }}>
                          <span><strong>Session ID:</strong> {sessionRefId || 'Draft'}</span>
                          <span><strong>Locked:</strong> {creditsLockedAt || 'Active Session'}</span>
                          <span><strong>Provenant Studio</strong></span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Footer Container */}
                  <div 
                    className="document-footer"
                    style={{ position: 'absolute', bottom: '0.4in', left: '1in', right: '1in', zIndex: 10 }}
                    onClick={(e) => { e.stopPropagation(); setIsEditingFooter(true); }}
                  >
                    {isEditingFooter ? (
                      <input
                        type="text"
                        autoFocus
                        placeholder="Type footer here..."
                        value={footerText}
                        onChange={(e) => setFooterText(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') setIsEditingFooter(false); }}
                        className="header-input"
                      />
                    ) : (
                      <div className="header-display" style={{ color: '#0f172a', fontWeight: 500 }}>{footerText}</div>
                    )}
                  </div>

                  <PageNumbersPlugin show={pageNumsOn} />

                </div>
              </div>
              
              <OnChangePlugin onChange={(editorState) => {
                const editorStateJSON = editorState.toJSON();
                localStorage.setItem(`vh_content_${currentDocId}`, JSON.stringify(editorStateJSON));

                editorState.read(() => {
                  const text = $getRoot().getTextContent().trim();
                  setWordCount(text ? text.split(/\s+/).length : 0);
                });

                setLastSaved("Unsaved Changes...");
                setTriggerAutoSave(prev => prev + 1);
              }} />

              <HistoryPlugin delay={0} />
              <ListPlugin />
              <AutoPaginationPlugin />
            </>
          )}
        </div>

        {/* --- RIGHT DOCKED STUDIO PANEL: LIVE SPLIT SHEET PREVIEW + VOICE SCRATCHPAD --- */}
        <div id="scratchpad-sidebar" className={`scratchpad-sidebar ${isRightPanelOpen ? '' : 'closed'}`}>
          <div
            className="scratchpad-toggle-handle"
            onClick={() => setIsRightPanelOpen(!isRightPanelOpen)}
            title={isRightPanelOpen ? 'Hide Studio Panel' : 'Show Live Splits & Voice Scratchpad'}
          >
            <span style={{ fontSize: '18px' }}>{isRightPanelOpen ? '▶' : '◀'}</span>
          </div>

          {/* Right Panel Tab Switcher */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid rgba(148, 163, 184, 0.16)', background: '#0b1120' }}>
            <button
              type="button"
              onClick={() => setRightPanelTab('splits')}
              style={{
                padding: '14px 10px',
                background: rightPanelTab === 'splits' ? '#0f172a' : 'transparent',
                color: rightPanelTab === 'splits' ? '#38bdf8' : '#94a3b8',
                border: 'none',
                borderBottom: rightPanelTab === 'splits' ? '2px solid #38bdf8' : '2px solid transparent',
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.6px',
                cursor: 'pointer',
              }}
            >
              📄 Live Splits
            </button>
            <button
              type="button"
              onClick={() => setRightPanelTab('voice')}
              style={{
                padding: '14px 10px',
                background: rightPanelTab === 'voice' ? '#0f172a' : 'transparent',
                color: rightPanelTab === 'voice' ? '#38bdf8' : '#94a3b8',
                border: 'none',
                borderBottom: rightPanelTab === 'voice' ? '2px solid #38bdf8' : '2px solid transparent',
                fontSize: '11px',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.6px',
                cursor: 'pointer',
              }}
            >
              🎙️ Voice ({voiceClips.length})
            </button>
          </div>

          {/* TAB 1: LIVE SPLIT SHEET PREVIEW (Matches index.html Preview) */}
          {rightPanelTab === 'splits' && (
            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto', flexGrow: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.7px', color: '#38bdf8', margin: 0 }}>
                  {studioMode === 'music' ? 'Live Split Sheet Preview' : 'Screenplay Credit Preview'}
                </h3>
                <span style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: isSplitValid ? 'rgba(0, 184, 148, 0.16)' : 'rgba(245, 158, 11, 0.18)',
                  color: isSplitValid ? '#00b894' : '#fbbf24',
                }}>
                  {totalSplit}% {isSplitValid ? '✓' : '≠ 100%'}
                </span>
              </div>

              {/* Collaborator Cards */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {collaborators.map((c, idx) => (
                  <div key={idx} className="studio-split-card">
                    <div
                      onClick={() => setIsSplitModalOpen(true)}
                      style={{ cursor: 'pointer', flex: 1, minWidth: 0 }}
                      title="Click to edit PRO, IPI #, Publisher, or Role"
                    >
                      <div style={{ fontWeight: 700, fontSize: '14px', color: '#f8fafc', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {c.name}
                      </div>
                      <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '2px' }}>
                        {studioMode === 'music'
                          ? `${c.role} • ${c.pro}${c.ipi ? ` • #${c.ipi}` : ''}`
                          : `${c.role} • Billing: ${c.creditBilling}`}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={c.split}
                        onChange={(e) => handleUpdateCollaborator(idx, 'split', Number(e.target.value))}
                        aria-label={`Split percentage for ${c.name}`}
                        style={{
                          width: '54px',
                          background: 'transparent',
                          border: '1px solid rgba(148, 163, 184, 0.2)',
                          borderRadius: '6px',
                          padding: '4px 6px',
                          color: '#00b894',
                          fontWeight: 800,
                          fontSize: '15px',
                          textAlign: 'right',
                          outline: 'none',
                        }}
                      />
                      <span style={{ color: '#00b894', fontWeight: 800, fontSize: '14px' }}>%</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Quick Collaborator Actions */}
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={handleQuickAddCollaborator}
                  style={{
                    flex: 1,
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px dashed rgba(148, 163, 184, 0.3)',
                    color: '#e2e8f0',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  + Add Co-Writer
                </button>
                <button
                  type="button"
                  onClick={handleSplitEvenly}
                  style={{
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(148, 163, 184, 0.22)',
                    color: '#cbd5e1',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  ⚖️ Split Evenly
                </button>
              </div>

              {/* Live Auto PRO Conversion / Credit Clarity Callout */}
              {studioMode === 'music' ? (
                <div style={{
                  fontSize: '11px',
                  lineHeight: 1.55,
                  color: '#a7f3d0',
                  background: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.28)',
                  borderRadius: '10px',
                  padding: '12px 14px',
                }}>
                  <strong>Auto PRO Conversion ({primaryCollab.name}):</strong> Exports exact{' '}
                  <strong>ASCAP ({(primaryCollab.split * 0.5).toFixed(1).replace(/\.0$/, '')}% W / {(primaryCollab.split * 0.5).toFixed(1).replace(/\.0$/, '')}% P)</strong> and{' '}
                  <strong>BMI ({primaryCollab.split}% W / {primaryCollab.split}% P)</strong> entries plus signature lines for all {collaborators.length} {collaborators.length === 1 ? 'writer' : 'writers'} in one click.
                </div>
              ) : (
                <div style={{
                  fontSize: '11px',
                  lineHeight: 1.55,
                  color: '#a7f3d0',
                  background: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.28)',
                  borderRadius: '10px',
                  padding: '12px 14px',
                }}>
                  <strong>Credit Clarity:</strong> Logs <strong>&amp;</strong> (writing team) vs. <strong>and</strong> (separate drafts), ownership shares, and sign-off lines before pitching.
                </div>
              )}

              {/* Primary Emerald CTA (Matches index.html Preview) */}
              <button
                type="button"
                onClick={() => setIsSplitModalOpen(true)}
                style={{
                  width: '100%',
                  background: '#00b894',
                  color: '#0f172a',
                  border: 'none',
                  padding: '12px 16px',
                  borderRadius: '8px',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                  boxShadow: '0 4px 12px rgba(0, 184, 148, 0.25)',
                }}
              >
                {studioMode === 'music' ? 'Edit Split Details & Export PDF' : 'Edit Credit Details & Export PDF'}
              </button>

              {/* One-Click Direct PDF Export */}
              <button
                type="button"
                onClick={handleExportSplitSheetPDF}
                style={{
                  width: '100%',
                  background: '#1e293b',
                  color: '#f8fafc',
                  border: '1px solid rgba(148, 163, 184, 0.25)',
                  padding: '9px 14px',
                  borderRadius: '8px',
                  fontWeight: 700,
                  fontSize: '12px',
                  cursor: 'pointer',
                }}
              >
                🖨️ Quick Print / Save PDF
              </button>
            </div>
          )}

          {/* TAB 2: VOICE SCRATCHPAD */}
          {rightPanelTab === 'voice' && (
            <div className="scratchpad-content" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '15px', overflowY: 'auto', flexGrow: 1 }}>
              <div className="voice-controls" style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: 'rgba(30, 41, 59, 0.55)', padding: '15px', borderRadius: '12px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
                <button 
                  onClick={toggleRecordingSession} 
                  style={{
                    background: isRecording ? '#0f172a' : '#e11d48', color: isRecording ? '#f43f5e' : 'white',
                    border: isRecording ? '2px solid #f43f5e' : 'none', padding: '12px', borderRadius: '8px', fontWeight: 700, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '13px'
                  }}
                >
                  <span>{isRecording ? '■' : '●'}</span> {isRecording ? 'Recording... Tap to Stop' : 'Record Voice Note'}
                </button>
                
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: '#94a3b8', paddingTop: '10px' }}>
                  <span>Or import beat/audio:</span>
                  <label style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px dashed rgba(255, 255, 255, 0.2)', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', color: '#e2e8f0' }}>
                    📁 Choose File
                    <input type="file" accept="audio/*" style={{ display: 'none' }} onChange={handleAudioFileInput} />
                  </label>
                </div>
              </div>

              <div className="voice-clips-list" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {voiceClips.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#64748b', fontSize: '12px', padding: '40px 10px', border: '2px dashed rgba(255, 255, 255, 0.08)', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '10px', alignItems: 'center' }}>
                    <span style={{ fontSize: '24px' }}>🎙️</span>
                    <p>No vocal takes or beats yet. Record a melody idea or import an audio track to keep it alongside your lyrics.</p>
                  </div>
                ) : (
                  voiceClips.map(clip => (
                    <div key={clip.id} style={{ background: 'rgba(30, 41, 59, 0.65)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '11px', color: '#94a3b8' }}>
                        <span style={{ fontWeight: 600, color: '#f8fafc', fontSize: '12px' }}>{clip.title}</span>
                        <button onClick={() => deleteVoiceClip(clip.id)} style={{ background: 'none', border: 'none', color: '#f43f5e', cursor: 'pointer', fontSize: '11px' }}>✖ Delete</button>
                      </div>
                      {clip.url ? <audio src={clip.url} controls style={{ width: '100%', height: '28px' }}></audio> : <div style={{ fontSize: '10px', color: '#64748b', fontStyle: 'italic' }}>Audio cached</div>}
                      <textarea 
                        value={clip.text} 
                        onChange={(e) => updateVoiceClipText(clip.id, e.target.value)} 
                        style={{ background: 'rgba(0, 0, 0, 0.2)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: '6px', padding: '8px', fontSize: '12px', color: '#e2e8f0', resize: 'vertical', minHeight: '50px', outline: 'none' }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                        <button onClick={() => saveRecordedClipLocalFile(clip.id)} style={{ background: '#00b894', color: '#0f172a', border: 'none', padding: '4px 8px', borderRadius: '6px', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}>💾 Save Audio</button>
                        <button onClick={() => setPendingTextInsert(" " + clip.text.trim() + " ")} style={{ background: '#38bdf8', color: '#0f172a', border: 'none', padding: '4px 8px', borderRadius: '6px', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}>📋 Insert Lyrics</button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Studio Reference Notes Sidebar Drawer */}
        {isSidebarOpen && (
          <div className="research-sidebar" style={{ width: '320px', background: '#fff', borderLeft: '1px solid #edebe9', padding: '15px', overflowY: 'auto', position: 'fixed', right: isRightPanelOpen ? '360px' : 0, top: '230px', height: 'calc(100vh - 270px)', zIndex: 50, borderRadius: '8px 0 0 8px', boxShadow: '-4px 0 15px rgba(0,0,0,0.1)' }}>
            <h3>Session Notes &amp; References</h3>
            <textarea 
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              placeholder="Paste reference track link, scene note, or sample info..." 
              style={{ width: '100%', height: '100px', padding: '8px', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '12px', marginBottom: '10px', outline: 'none' }}
            />
            <button className="author-add-btn" onClick={handleAddSource} style={{ marginBottom: '15px', padding: '8px', width: '100%', cursor: 'pointer', background: '#3b82f6', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 'bold' }}>+ Save Note</button>
            <div>
              {sources.map((src, idx) => (
                <div key={idx} className="source-card" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', padding: '10px', borderRadius: '6px', fontSize: '12px', marginBottom: '8px', position: 'relative' }}>
                  <span className="source-delete" onClick={() => handleRemoveSource(idx)} style={{ position: 'absolute', top: '5px', right: '8px', color: '#ef4444', cursor: 'pointer', fontWeight: 'bold' }}>×</span>
                  <strong>Note #{idx + 1}</strong>
                  <p style={{ color: '#64748b', fontSize: '11px', marginTop: '3px' }}>{src}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* --- SPLIT SHEET / SCREENPLAY CREDITS MODAL --- */}
      {isSplitModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.85)', zIndex: 120, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: 'system-ui, sans-serif' }}>
          <div style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: '16px', width: '100%', maxWidth: '860px', maxHeight: '90vh', overflowY: 'auto', padding: '28px', color: '#f8fafc', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.6)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
              <div>
                <h2 style={{ fontSize: '1.35rem', fontWeight: 800 }}>
                  {studioMode === 'music' ? '🎵 Songwriting Split Sheet & Session Credits' : '🎬 Screenplay Co-Writer Credit Sheet'}
                </h2>
                <p style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
                  Lock collaborator shares and export a signable PDF before anyone leaves the session.
                </p>
              </div>
              <button onClick={() => setIsSplitModalOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '18px', cursor: 'pointer', fontWeight: 'bold' }}>✕</button>
            </div>

            {/* Session Details Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', background: '#0f172a', padding: '14px', borderRadius: '10px', marginBottom: '18px', border: '1px solid #334155' }}>
              <div>
                <label style={{ display: 'block', fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase', marginBottom: '4px' }}>Project Title</label>
                <input value={docName} onChange={(e) => setDocName(e.target.value)} style={{ width: '100%', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
              </div>
              {studioMode === 'music' ? (
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase', marginBottom: '4px' }}>ISRC (Optional)</label>
                  <input value={isrc} onChange={(e) => setIsrc(e.target.value)} placeholder="US-XXX-26-00001" style={{ width: '100%', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
                </div>
              ) : (
                <div>
                  <label style={{ display: 'block', fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase', marginBottom: '4px' }}>Underlying Material (Optional)</label>
                  <input value={underlyingMaterial} onChange={(e) => setUnderlyingMaterial(e.target.value)} placeholder="e.g. Original treatment by..." style={{ width: '100%', background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '6px', padding: '6px 8px', fontSize: '12px' }} />
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '6px', fontSize: '12px' }}>
                {studioMode === 'music' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <input type="checkbox" checked={containsSamples} onChange={(e) => setContainsSamples(e.target.checked)} />
                    Contains Samples / Interpolations
                  </label>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={noAiUsed} onChange={(e) => setNoAiUsed(e.target.checked)} />
                  100% Human-Written (No Generative AI)
                </label>
              </div>
            </div>

            {/* Collaborators Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700 }}>
                Collaborators &amp; Ownership Splits{' '}
                <span style={{ color: isSplitValid ? '#10b981' : '#f59e0b', marginLeft: '8px' }}>
                  (Total: {totalSplit}% {isSplitValid ? '✓' : '— Must equal 100%'})
                </span>
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" onClick={handleSplitEvenly} style={{ background: '#334155', color: '#f8fafc', border: 'none', padding: '5px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>
                  ⚖️ Split Evenly
                </button>
                <button
                  type="button"
                  onClick={handleQuickAddCollaborator}
                  style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '5px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                >
                  + Add Collaborator
                </button>
              </div>
            </div>

            {/* Collaborator Rows */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
              {collaborators.map((c, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: studioMode === 'music' ? '1.3fr 1fr 0.8fr 1fr 1.1fr 0.7fr 30px' : '1.5fr 1.2fr 1.1fr 0.8fr 30px', gap: '8px', alignItems: 'center', background: '#0f172a', padding: '10px', borderRadius: '8px', border: '1px solid #334155' }}>
                  <input value={c.name} onChange={(e) => handleUpdateCollaborator(idx, 'name', e.target.value)} placeholder="Legal Name" style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px' }} />
                  <input value={c.role} onChange={(e) => handleUpdateCollaborator(idx, 'role', e.target.value)} placeholder={studioMode === 'music' ? 'Role (Lyrics, Beat...)' : 'Credit (Written by...)'} style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px' }} />
                  {studioMode === 'music' ? (
                    <>
                      <select value={c.pro} onChange={(e) => handleUpdateCollaborator(idx, 'pro', e.target.value)} style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px' }}>
                        <option value="ASCAP">ASCAP</option>
                        <option value="BMI">BMI</option>
                        <option value="SESAC">SESAC</option>
                        <option value="GMR">GMR</option>
                        <option value="Unaffiliated">None</option>
                      </select>
                      <input value={c.ipi} onChange={(e) => handleUpdateCollaborator(idx, 'ipi', e.target.value)} placeholder="IPI / CAE #" style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px' }} />
                      <input value={c.publisher} onChange={(e) => handleUpdateCollaborator(idx, 'publisher', e.target.value)} placeholder="Publisher" style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px' }} />
                    </>
                  ) : (
                    <select value={c.creditBilling} onChange={(e) => handleUpdateCollaborator(idx, 'creditBilling', e.target.value as '&' | 'and')} style={{ background: '#1e293b', color: '#fff', border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px' }}>
                      <option value="&">&amp; (Team)</option>
                      <option value="and">and (Separate)</option>
                    </select>
                  )}
                  <input type="number" step="0.5" min="0" max="100" value={c.split} onChange={(e) => handleUpdateCollaborator(idx, 'split', Number(e.target.value))} style={{ background: '#1e293b', color: '#10b981', fontWeight: 700, border: '1px solid #475569', borderRadius: '5px', padding: '6px', fontSize: '12px', textAlign: 'right' }} />
                  <button type="button" onClick={() => handleRemoveAuthor(idx)} style={{ background: 'none', border: 'none', color: '#f43f5e', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px' }} title="Remove">×</button>
                </div>
              ))}
            </div>

            {studioMode === 'music' && (
              <div style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '8px', padding: '10px 14px', fontSize: '11px', color: '#a7f3d0', marginBottom: '20px' }}>
                <strong>Auto-Included on Export:</strong> Your PDF automatically prints exact registration numbers for both <strong>ASCAP (100% scale: 50% Writer / 50% Publisher)</strong> and <strong>BMI (200% scale: 100% Writer / 100% Publisher)</strong>, plus signature lines for every collaborator.
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #334155', paddingTop: '16px', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                onClick={handleStampCredits}
                style={{ background: '#334155', color: '#fff', border: '1px solid #475569', padding: '10px 16px', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}
              >
                {isCreditsStamped ? '🔄 Update Credits Stamp on Doc' : '📌 Stamp Credits on Doc'}
              </button>
              <div style={{ display: 'flex', gap: '10px' }}>
                <button type="button" onClick={() => setIsSplitModalOpen(false)} style={{ background: 'transparent', color: '#94a3b8', border: '1px solid #475569', padding: '10px 16px', borderRadius: '8px', fontWeight: 700, fontSize: '12px', cursor: 'pointer' }}>
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleExportSplitSheetPDF}
                  style={{ background: '#00b894', color: '#0f172a', border: 'none', padding: '10px 20px', borderRadius: '8px', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
                >
                  🖨️ Print / Save PDF {studioMode === 'music' ? 'Split Sheet' : 'Credit Sheet'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* --- SESSIONS LIBRARY MODAL --- */}
      {isLibraryOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.8)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui, sans-serif' }}>
          <div style={{ background: '#1e293b', border: '1px solid #475569', borderRadius: '16px', width: '100%', maxWidth: '600px', padding: '30px', color: '#fff', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <h2 style={{ fontSize: '1.4rem', fontWeight: 800 }}>📂 Studio Sessions Library</h2>
              <button onClick={() => setIsLibraryOpen(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: '18px', cursor: 'pointer', fontWeight: 'bold' }}>✕</button>
            </div>

            <p style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '20px' }}>
              Manage, switch, rename, or delete your saved songs and scripts from the team cloud.
            </p>

            <div style={{ maxHeight: '350px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '20px' }}>
              {documentList.map((doc) => (
                <div 
                  key={doc.id}
                  onClick={() => { setIsLibraryOpen(false); handleSwitchDocument(doc.id); }}
                  style={{
                    background: doc.id === currentDocId ? 'rgba(59, 130, 246, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                    border: doc.id === currentDocId ? '1px solid #3b82f6' : '1px solid rgba(255, 255, 255, 0.08)',
                    padding: '14px 18px', borderRadius: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    cursor: 'pointer', transition: 'all 0.2s ease'
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '14px', color: '#f8fafc' }}>
                      {doc.id === currentDocId ? '🟢 ' : '☁️ '} {doc.title}
                    </div>
                    <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '3px' }}>
                      ID: {doc.id} {doc.id === currentDocId ? '• (Active Session)' : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }} onClick={(e) => e.stopPropagation()}>
                    <button 
                      onClick={(e) => handleLibraryRename(doc.id, e)}
                      style={{ background: '#334155', border: 'none', color: '#cbd5e1', padding: '6px 10px', borderRadius: '6px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      ✏️ Rename
                    </button>
                    <button 
                      onClick={(e) => handleDeleteDocument(doc.id, e)}
                      style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#ef4444', padding: '6px 10px', borderRadius: '6px', fontSize: '11px', cursor: 'pointer', fontWeight: 'bold' }}
                    >
                      🗑️ Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '20px' }}>
              <button 
                onClick={() => { setIsLibraryOpen(false); handleNewDocument(); }}
                style={{ background: 'var(--brand-accent)', color: 'var(--brand-dark)', border: 'none', padding: '10px 16px', borderRadius: '8px', fontWeight: 800, fontSize: '13px', cursor: 'pointer' }}
              >
                + Create New Session
              </button>
              <button 
                onClick={() => setIsLibraryOpen(false)}
                style={{ background: '#475569', color: '#fff', border: 'none', padding: '10px 16px', borderRadius: '8px', fontWeight: 700, fontSize: '13px', cursor: 'pointer' }}
              >
                Close Library
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="status-bar">
        <div>Words: <span>{wordCount}</span> | Mode: {studioMode === 'music' ? 'Music' : 'Screenplay'} | Tempo: {bpm} BPM | Splits: {totalSplit}% | Status: {docStatus}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ height: '8px', width: '8px', backgroundColor: '#3b82f6', borderRadius: '50%', display: 'inline-block' }}></span>
          {lastSaved}
        </div>
      </div>
    </LexicalComposer>
  );
}
