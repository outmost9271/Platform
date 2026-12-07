import { loadModule } from '@Utils/ModuleApi'

export interface ProductLine {
  id: string
  name: string
  description: string
}
export interface ProductLineList {
  items: ProductLine[]
  total: number
  page: number
  requestToken: string
}
export const productLinesUrl = '/api/product-lines'
export const loadProductLines = (url: string) => loadModule<ProductLineList>(url)
