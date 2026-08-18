// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

import { act, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { RpcStub } from 'capnweb'
import type { AiChatAuthorInfo, AiModelConfig, AuthenticatedApi } from '@gadgets/workshop-shared/api'

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Kumo's real controls are heavier than these tests need; each stub keeps only the props the
// modal drives it with. SensitiveInput takes onValueChange rather than onChange, like the real one.
vi.mock('@cloudflare/kumo', () => {
  const Dialog = Object.assign(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
    {
      Root: ({ children }: { children: ReactNode }) => <>{children}</>,
      Title: ({ children }: { children: ReactNode }) => <h1>{children}</h1>,
      Close: ({ render }: { render: (props: object) => ReactNode }) => render({}),
    },
  )
  const Select = Object.assign(
    ({ children, onValueChange }: {
      children: ReactNode
      onValueChange: (value: string) => void
    }) => (
      <button type="button" data-testid="model-select"
              onClick={() => onValueChange('other-ollama')}>
        {children}
      </button>
    ),
    { Option: ({ children }: { children: ReactNode }) => <div>{children}</div> },
  )
  const Collapsible = {
    Root: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    DefaultTrigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
    DefaultPanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  }
  return {
    Dialog,
    Select,
    Collapsible,
    Button: ({ children, variant, loading, icon, ...props }: {
      variant?: string, loading?: boolean, icon?: ReactNode,
    } & ComponentProps<'button'>) => (
      <button type="button" {...props}>{icon}{children}</button>
    ),
    Input: ({ label, description, error, variant, ...props }: {
      label?: string, description?: string, error?: string, variant?: string,
    } & ComponentProps<'input'>) => <input aria-label={label} {...props} />,
    SensitiveInput: ({ label, description, error, variant, onValueChange, ...props }: {
      label?: string, description?: string, error?: string, variant?: string,
      onValueChange?: (value: string) => void,
    } & Omit<ComponentProps<'input'>, 'onChange'>) => (
      <input
        aria-label={label}
        onChange={(e) => onValueChange?.(e.target.value)}
        {...props}
      />
    ),
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
    useKumoToastManager: () => ({ add: vi.fn<(toast: unknown) => void>() }),
  }
})

vi.mock('./components/WorkshopControls', () => ({
  WorkshopIconButton: ({ children, danger, ...props }: {
    danger?: boolean,
  } & ComponentProps<'button'>) => (
    <button type="button" {...props}>{children}</button>
  ),
}))

import AddModelModal from './AddModelModal'

type AddModel = (profile: AiChatAuthorInfo, config: AiModelConfig) => Promise<void>

describe('AddModelModal custom headers', () => {
  let root: Root | undefined
  let container: HTMLDivElement | undefined

  afterEach(() => {
    act(() => root?.unmount())
    container?.remove()
    vi.restoreAllMocks()
    root = undefined
    container = undefined
  })

  // Renders the dialog and picks a provider, which is what reveals the credential fields.
  async function render(addModel: Mock<AddModel>) {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => {
      root!.render(
        <AddModelModal
          visible={true}
          onCancel={() => {}}
          onSuccess={() => {}}
          authenticatedApi={{ addModel } as unknown as RpcStub<AuthenticatedApi>}
          aiConfig={{ enabled: false }}
        />,
      )
      await Promise.resolve()
    })
    await act(async () => {
      container!.querySelector<HTMLElement>('[data-testid="model-select"]')!.click()
      await Promise.resolve()
    })
    return container!
  }

  function inputByLabel(label: string): HTMLInputElement {
    return container!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  }

  function buttonByText(text: string): HTMLButtonElement {
    return [...container!.querySelectorAll('button')].find(b => b.textContent === text)!
  }

  function removeButton(index: number): HTMLButtonElement {
    return container!.querySelector<HTMLButtonElement>(
        `button[aria-label="Remove header ${index + 1}"]`)!
  }

  // React tracks the input's value on the DOM node, so a plain assignment is ignored; go through
  // the native setter the way React's own test utilities do.
  async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
          .set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await Promise.resolve()
    })
  }

  async function addHeaderRow(name: string, value: string, index: number) {
    await act(async () => {
      buttonByText('Add header').click()
      await Promise.resolve()
    })
    await type(inputByLabel(`Header ${index + 1} name`), name)
    await type(inputByLabel(`Header ${index + 1} value`), value)
  }

  async function fillRequiredFields() {
    await type(inputByLabel('Model ID'), 'my-model')
    await type(inputByLabel('Display Name'), 'My Model')
  }

  async function submit() {
    await act(async () => {
      buttonByText('Add Model').click()
      await Promise.resolve()
    })
  }

  it('sends the configured headers with the model config', async () => {
    const addModel = vi.fn<AddModel>().mockResolvedValue(undefined)
    await render(addModel)
    await fillRequiredFields()
    await addHeaderRow('X-Tenant-Id', 'acme', 0)
    await addHeaderRow('Authorization', 'Bearer secret', 1)
    await submit()

    expect(addModel).toHaveBeenCalledOnce()
    expect(addModel.mock.calls[0][1].headers).toEqual({
      'X-Tenant-Id': 'acme',
      Authorization: 'Bearer secret',
    })
  })

  it('omits the field entirely when no header is configured', async () => {
    const addModel = vi.fn<AddModel>().mockResolvedValue(undefined)
    await render(addModel)
    await fillRequiredFields()
    await submit()

    expect(addModel).toHaveBeenCalledOnce()
    expect(addModel.mock.calls[0][1]).not.toHaveProperty('headers')
  })

  it('ignores a row the user added but never filled in', async () => {
    const addModel = vi.fn<AddModel>().mockResolvedValue(undefined)
    await render(addModel)
    await fillRequiredFields()
    await act(async () => {
      buttonByText('Add header').click()
      await Promise.resolve()
    })
    await submit()

    expect(addModel).toHaveBeenCalledOnce()
    expect(addModel.mock.calls[0][1]).not.toHaveProperty('headers')
  })

  it('refuses to submit a malformed header, and says which one', async () => {
    const addModel = vi.fn<AddModel>().mockResolvedValue(undefined)
    const rendered = await render(addModel)
    await fillRequiredFields()
    await addHeaderRow('X Tenant', 'acme', 0)
    await submit()

    expect(addModel).not.toHaveBeenCalled()
    expect(rendered.textContent).toContain('Invalid header name "X Tenant"')
  })

  it('refuses two rows naming the same header', async () => {
    const addModel = vi.fn<AddModel>().mockResolvedValue(undefined)
    const rendered = await render(addModel)
    await fillRequiredFields()
    await addHeaderRow('X-Tenant-Id', 'acme', 0)
    await addHeaderRow('x-tenant-id', 'other', 1)
    await submit()

    expect(addModel).not.toHaveBeenCalled()
    expect(rendered.textContent).toContain('Two custom headers are both named')
  })

  it('drops a removed row', async () => {
    const addModel = vi.fn<AddModel>().mockResolvedValue(undefined)
    await render(addModel)
    await fillRequiredFields()
    await addHeaderRow('X-Keep', 'yes', 0)
    await addHeaderRow('X-Drop', 'no', 1)
    await act(async () => {
      removeButton(1).click()
      await Promise.resolve()
    })
    await submit()

    expect(addModel.mock.calls[0][1].headers).toEqual({ 'X-Keep': 'yes' })
  })
})
