import { Copy, HardDrive, Pencil, Star, Tag, Trash2, Wrench } from "lucide-react";
import { useExplorer } from "../../store/explorer";
import { FormatIcon } from "../../lib/fileIcons";
import { FolderIcon } from "../files/FolderIcon";
import { SettingsRow, SettingsSection, SettingsSwitch } from "./shared";

function SamplePage({ word }: { word: boolean }) {
  return (
    <svg viewBox="0 0 42 54" width="36" height="46" className="thumb-frame rounded-[2px]" aria-hidden="true">
      <rect width="42" height="54" fill="white" />
      {word && <>
        <rect x="5" y="6" width="21" height="3" rx="1" fill="#2964b9" />
        <path d="M5 24V13H37V24Z" fill="#dceaff" />
        <path d="M5 24L16 17L23 22L30 15L37 24" fill="#659de3" />
      </>}
      {Array.from({ length: word ? 5 : 10 }, (_, i) => (
        <rect key={i} x="5" y={(word ? 29 : 7) + i * 4} width={[30, 25, 32, 29, 17][i % 5]} height="1.5" rx="0.75" fill="#87919f" />
      ))}
    </svg>
  );
}

const options = [
  { key: "textThumbnails", title: "文本文件", ext: "txt", detail: "TXT、Markdown、日志、CSV 等。源代码保留类型图标。" },
  { key: "wordThumbnails", title: "Word 文档", ext: "docx", detail: "使用文档内嵌或系统提供的预览，没有可用预览时显示图标。" },
] as const;

export function ThumbnailSettings() {
  const enabled = useExplorer(state => state.showThumbnails);
  const toggle = useExplorer(state => state.setShowThumbnails);
  const text = useExplorer(state => state.textThumbnails);
  const word = useExplorer(state => state.wordThumbnails);
  const choose = useExplorer(state => state.setDocumentThumbnails);
  return (
    <SettingsSection title="缩略图">
      <SettingsRow title="显示缩略图" detail="关闭后，文件区仅显示类型图标。右侧信息面板和快速预览不受影响。">
        <SettingsSwitch label="显示缩略图" selected={enabled} onChange={toggle} />
      </SettingsRow>
      {options.map(({ key, title, ext, detail }) => {
        const selected = key === "textThumbnails" ? text : word;
        return (
          <div className="document-option" key={key}>
            <div className="document-sample" aria-hidden="true">
              {enabled && selected ? <SamplePage word={ext === "docx"} /> : <FormatIcon ext={ext} size={50} />}
            </div>
            <div>
              <div className="text-[13px]">{title}</div>
              <p className="mt-0.5 text-[11.5px] leading-[17px] text-mac-muted">{detail}</p>
            </div>
            <div role="group" aria-label={`${title}显示方式`} className="view-size__presets document-choice">
              {[false, true].map(value => (
                <button key={String(value)} type="button" disabled={!enabled}
                  aria-pressed={selected === value} onClick={() => choose(key, value)}>
                  {value ? "缩略图" : "默认图标"}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </SettingsSection>
  );
}

export function ListingSample() {
  const hidden = useExplorer(state => state.showHidden);
  const extensions = useExplorer(state => state.appearance.showExtensions);
  const first = useExplorer(state => state.foldersFirst);
  return (
    <div className="sample-inset" aria-label="文件显示示例">
      <div className="flex flex-col gap-0.5">
        <div className="sample-line" style={{ order: first ? -1 : 1 }}><FolderIcon size={18} hasContent />项目资料</div>
        <div className="sample-line accent-wash"><FormatIcon ext="pdf" />年度报告{extensions && ".pdf"}</div>
        {hidden && <div className="sample-line"><FolderIcon size={18} hidden />.cache</div>}
      </div>
    </div>
  );
}

export function SelectionSample() {
  const checkboxes = useExplorer(state => state.itemCheckboxes);
  const bar = useExplorer(state => state.selectionBar);
  const single = useExplorer(state => state.singleClickOpen);
  return (
    <div className="sample-inset" aria-label="选择操作示例">
      <div className="sample-line accent-wash">
        {checkboxes && <span className="accent-fill grid size-4 place-items-center rounded-[3px] text-white">✓</span>}
        <FolderIcon size={18} hasContent />项目资料
        <span className="ml-auto text-[11px]">{single ? "单击打开" : "双击打开"}</span>
      </div>
      <div className="sample-line mt-1 flex-wrap border-t border-mac-line text-mac-muted">
        已选 1 项
        {bar && <><Copy size={13} />复制<Pencil size={13} />重命名<Trash2 size={13} />删除</>}
      </div>
    </div>
  );
}

export function SidebarSample() {
  const sections = useExplorer(state => state.sidebarSections);
  const favorites = useExplorer(state => state.sidebarFavorites);
  const specials = useExplorer(state => state.specials);
  const hidden = useExplorer(state => state.hiddenSpecialFolders);
  const places = specials.filter(item => !hidden.includes(item.id));
  return (
    <div className="sample-inset flex flex-wrap items-center gap-1 text-[12px]" aria-label="侧边栏分区示例">
      <span className="sample-line accent-wash"><FolderIcon size={16} />首页</span>
      {sections.pinned && <span className="sample-line"><Star size={14} />我的收藏</span>}
      {favorites && places.map(place => <span className="sample-line" key={place.id}><FolderIcon size={16} />{place.name}</span>)}
      {sections.locations && <span className="sample-line"><HardDrive size={14} />位置</span>}
      {sections.tags && <span className="sample-line"><Tag size={14} />标签</span>}
      {sections.tools && <span className="sample-line"><Wrench size={14} />工具</span>}
    </div>
  );
}
