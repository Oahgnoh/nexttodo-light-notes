import { capacityLevel, formatStorageBytes, STORAGE_LIMIT } from './notes'
import './capacity.css'

const info = document.getElementById('capacityInfo')!
info.querySelector('.usage')!.innerHTML = `
  <div id="capacityText"><span id="capacityLabel"></span><span id="capacityAmount"></span><strong id="capacityPercent"></strong></div>
  <div id="capacityMeter" role="meter" aria-labelledby="capacityLabel" aria-valuemin="0"><div></div></div>
  <div id="capacityWarning" hidden><nt-icon name="triangle-alert" size="15" aria-hidden="true"></nt-icon><span id="capacityHint"></span></div>`
const meter = document.getElementById('capacityMeter')!
meter.setAttribute('aria-valuemax', String(STORAGE_LIMIT))

export function updateCapacityInfo(bytes: number) {
  const zh = nt.context.language === 'zh'
  const level = capacityLevel(bytes)
  const percent = Math.min(100, bytes * 100 / STORAGE_LIMIT)
  document.getElementById('capacityLabel')!.textContent = zh ? '容量估算' : 'Storage estimate'
  document.getElementById('capacityAmount')!.textContent = `${formatStorageBytes(bytes)} / ${formatStorageBytes(STORAGE_LIMIT)}`
  document.getElementById('capacityPercent')!.textContent = percent > 0 && percent < 1 ? '<1%' : `${Math.floor(percent)}%`
  const exact = `${bytes.toLocaleString()} / ${STORAGE_LIMIT.toLocaleString()} B`
  meter.setAttribute('aria-valuenow', String(Math.min(bytes, STORAGE_LIMIT)))
  meter.setAttribute('aria-valuetext', exact)
  info.title = exact
  meter.style.setProperty('--used', `${percent}%`)
  document.getElementById('capacityHint')!.textContent = bytes >= STORAGE_LIMIT
    ? (zh ? '空间已满，请先备份再清理笔记。' : 'Storage full. Back up your notes before freeing space.')
    : (zh ? '空间即将用满，请尽快备份。' : 'Almost full. Back up your notes soon.')
  document.getElementById('capacityWarning')!.hidden = level !== 'critical'
  info.dataset.level = level
  return level
}
