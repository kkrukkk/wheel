export const sectorMediaFields = [
  {
    field: 'iconPath',
    label: 'Иконка подарка',
    upload: 'Загрузить иконку',
    remove: 'Убрать иконку',
  },
  {
    field: 'resultImagePath',
    label: 'Изображение сертификата',
    upload: 'Загрузить изображение',
    remove: 'Убрать изображение',
  },
] as const

export type UploadTarget =
  | 'background'
  | 'logo'
  | 'og'
  | {
      sector: import('~~/shared/schemas/campaign').SectorEditorInput
      field: (typeof sectorMediaFields)[number]['field']
    }
export interface MediaControls {
  uploadingMedia: boolean
  uploadSection?: 'background' | 'branding' | 'sector'
  uploadError: string | null
  handleMediaUpload: (event: Event, target: UploadTarget) => Promise<void>
}
