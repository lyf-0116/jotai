import { StrictMode, useEffect, useRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useAtom, useAtomValue, useSetAtom } from 'jotai/react'
import { atom, createStore } from 'jotai/vanilla'
import type { Atom, PrimitiveAtom } from 'jotai/vanilla'
import { splitAtom } from 'jotai/vanilla/utils'
import { useCommitCount } from '../../test-utils.js'

type TodoItem = { task: string; checked?: boolean }

it('no unnecessary updates when updating atoms', () => {
  const todosAtom = atom<TodoItem[]>([
    { task: 'get cat food', checked: false },
    { task: 'get dragon food', checked: false },
  ])

  const TaskList = ({ listAtom }: { listAtom: typeof todosAtom }) => {
    const [atoms, dispatch] = useAtom(splitAtom(listAtom))
    return (
      <>
        TaskListUpdates: {useCommitCount()}
        {atoms.map((anAtom) => (
          <TaskItem
            key={`${anAtom}`}
            onRemove={() => dispatch({ type: 'remove', atom: anAtom })}
            itemAtom={anAtom}
          />
        ))}
      </>
    )
  }

  const TaskItem = ({
    itemAtom,
  }: {
    itemAtom: PrimitiveAtom<TodoItem>
    onRemove: () => void
  }) => {
    const [value, onChange] = useAtom(itemAtom)
    const toggle = () =>
      onChange((value) => ({ ...value, checked: !value.checked }))
    return (
      <li>
        {value.task} commits: {useCommitCount()}
        <input
          data-testid={`${value.task}-checkbox`}
          type="checkbox"
          checked={value.checked || false}
          onChange={toggle}
        />
      </li>
    )
  }

  render(
    <>
      <TaskList listAtom={todosAtom} />
    </>,
  )

  expect(screen.getByText('TaskListUpdates: 1')).toBeInTheDocument()
  expect(screen.getByText('get cat food commits: 1')).toBeInTheDocument()
  expect(screen.getByText('get dragon food commits: 1')).toBeInTheDocument()

  const catBox = screen.getByTestId('get cat food-checkbox') as HTMLInputElement
  const dragonBox = screen.getByTestId(
    'get dragon food-checkbox',
  ) as HTMLInputElement

  expect(catBox).not.toBeChecked()
  expect(dragonBox).not.toBeChecked()

  fireEvent.click(catBox)
  expect(screen.getByText('TaskListUpdates: 1')).toBeInTheDocument()
  expect(screen.getByText('get cat food commits: 2')).toBeInTheDocument()
  expect(screen.getByText('get dragon food commits: 1')).toBeInTheDocument()

  expect(catBox).toBeChecked()
  expect(dragonBox).not.toBeChecked()

  fireEvent.click(dragonBox)
  expect(screen.getByText('TaskListUpdates: 1')).toBeInTheDocument()
  expect(screen.getByText('get cat food commits: 2')).toBeInTheDocument()
  expect(screen.getByText('get dragon food commits: 2')).toBeInTheDocument()

  expect(catBox).toBeChecked()
  expect(dragonBox).toBeChecked()
})

it('keeps unchanged rows stable across equivalent snapshots', () => {
  type Row = { id: string; value: number; note: string }
  const rowsAtom = atom<Row[]>([
    { id: 'a', value: 1, note: 'alpha' },
    { id: 'b', value: 2, note: 'beta' },
    { id: 'c', value: 3, note: 'gamma' },
  ])
  const rowAtomsAtom = splitAtom(rowsAtom, (row) => row.id)
  const rowRenders = new Map<string, number>()
  const rowMounts = new Map<string, number>()

  const RowView = ({ rowAtom }: { rowAtom: PrimitiveAtom<Row> }) => {
    const [row] = useAtom(rowAtom)
    rowRenders.set(row.id, (rowRenders.get(row.id) || 0) + 1)
    useEffect(() => {
      rowMounts.set(row.id, (rowMounts.get(row.id) || 0) + 1)
    }, [row.id])
    return <div>{`${row.id}: ${row.value}`}</div>
  }

  const List = () => {
    const rowAtoms = useAtomValue(rowAtomsAtom)
    return (
      <div>
        {rowAtoms.map((rowAtom) => (
          <RowView key={rowAtom.toString()} rowAtom={rowAtom} />
        ))}
      </div>
    )
  }

  const Controls = () => {
    const setRows = useSetAtom(rowsAtom)
    return (
      <div>
        <button
          onClick={() => setRows((rows) => rows.map((row) => ({ ...row })))}
        >
          refresh
        </button>
        <button
          onClick={() =>
            setRows((rows) =>
              rows.map((row) =>
                row.id === 'b' ? { ...row, value: row.value + 10 } : row,
              ),
            )
          }
        >
          update
        </button>
      </div>
    )
  }

  render(
    <>
      <List />
      <Controls />
    </>,
  )

  expect([...rowRenders.values()]).toEqual([1, 1, 1])

  fireEvent.click(screen.getByText('refresh'))
  expect([...rowRenders.values()]).toEqual([1, 1, 1])
  expect([...rowMounts.values()]).toEqual([1, 1, 1])

  fireEvent.click(screen.getByText('update'))
  expect(rowRenders.get('a')).toBe(1)
  expect(rowRenders.get('b')).toBe(2)
  expect(rowRenders.get('c')).toBe(1)
  expect([...rowMounts.values()]).toEqual([1, 1, 1])
})

it('writes to a row atom by key after the list is reordered', () => {
  type Row = { id: string; value: number }
  const rowsAtom = atom<Row[]>([
    { id: 'a', value: 1 },
    { id: 'b', value: 2 },
    { id: 'c', value: 3 },
  ])
  const rowAtomsAtom = splitAtom(rowsAtom, (row) => row.id)
  const store = createStore()
  const initialAtoms = store.get(rowAtomsAtom)

  store.set(rowsAtom, [
    { id: 'c', value: 3 },
    { id: 'a', value: 1 },
    { id: 'b', value: 2 },
  ])
  const reorderedAtoms = store.get(rowAtomsAtom)
  expect(reorderedAtoms).toEqual([
    initialAtoms[2],
    initialAtoms[0],
    initialAtoms[1],
  ])

  store.set(initialAtoms[0]!, (row) => ({ ...row, value: 10 }))
  expect(store.get(rowsAtom)).toEqual([
    { id: 'c', value: 3 },
    { id: 'a', value: 10 },
    { id: 'b', value: 2 },
  ])
})

it('removing atoms', () => {
  const todosAtom = atom<TodoItem[]>([
    { task: 'get cat food', checked: false },
    { task: 'get dragon food', checked: false },
    { task: 'help nana', checked: false },
  ])

  const TaskList = ({ listAtom }: { listAtom: typeof todosAtom }) => {
    const [atoms, dispatch] = useAtom(splitAtom(listAtom))
    return (
      <>
        {atoms.map((anAtom) => (
          <TaskItem
            key={`${anAtom}`}
            onRemove={() => dispatch({ type: 'remove', atom: anAtom })}
            itemAtom={anAtom}
          />
        ))}
      </>
    )
  }

  const TaskItem = ({
    itemAtom,
    onRemove,
  }: {
    itemAtom: PrimitiveAtom<TodoItem>
    onRemove: () => void
  }) => {
    const [value] = useAtom(itemAtom)
    return (
      <li>
        <div>{value.task}</div>
        <button data-testid={`${value.task}-removebutton`} onClick={onRemove}>
          X
        </button>
      </li>
    )
  }

  render(
    <StrictMode>
      <TaskList listAtom={todosAtom} />
    </StrictMode>,
  )

  expect(screen.getByText('get cat food')).toBeInTheDocument()
  expect(screen.getByText('get dragon food')).toBeInTheDocument()
  expect(screen.getByText('help nana')).toBeInTheDocument()

  fireEvent.click(screen.getByTestId('get cat food-removebutton'))
  expect(screen.queryByText('get cat food')).not.toBeInTheDocument()
  expect(screen.getByText('get dragon food')).toBeInTheDocument()
  expect(screen.getByText('help nana')).toBeInTheDocument()

  fireEvent.click(screen.getByTestId('get dragon food-removebutton'))
  expect(screen.queryByText('get cat food')).not.toBeInTheDocument()
  expect(screen.queryByText('get dragon food')).not.toBeInTheDocument()
  expect(screen.getByText('help nana')).toBeInTheDocument()

  fireEvent.click(screen.getByTestId('help nana-removebutton'))
  expect(screen.queryByText('get cat food')).not.toBeInTheDocument()
  expect(screen.queryByText('get dragon food')).not.toBeInTheDocument()
  expect(screen.queryByText('help nana')).not.toBeInTheDocument()
})

it('inserting atoms', () => {
  const todosAtom = atom<TodoItem[]>([
    { task: 'get cat food' },
    { task: 'get dragon food' },
    { task: 'help nana' },
  ])

  const TaskList = ({ listAtom }: { listAtom: typeof todosAtom }) => {
    const [atoms, dispatch] = useAtom(splitAtom(listAtom))
    return (
      <>
        <ul data-testid="list">
          {atoms.map((anAtom) => (
            <TaskItem
              key={`${anAtom}`}
              onInsert={(newValue) =>
                dispatch({
                  type: 'insert',
                  value: newValue,
                  before: anAtom,
                })
              }
              itemAtom={anAtom}
            />
          ))}
        </ul>
        <button
          data-testid="addtaskbutton"
          onClick={() =>
            dispatch({
              type: 'insert',
              value: { task: 'end' },
            })
          }
        >
          add task
        </button>
      </>
    )
  }

  let taskCount = 1
  const TaskItem = ({
    itemAtom,
    onInsert,
  }: {
    itemAtom: PrimitiveAtom<TodoItem>
    onInsert: (newValue: TodoItem) => void
  }) => {
    const [value] = useAtom(itemAtom)
    return (
      <li>
        <div>{value.task}</div>
        <button
          data-testid={`${value.task}-insertbutton`}
          onClick={() => onInsert({ task: 'new task' + taskCount++ })}
        >
          +
        </button>
      </li>
    )
  }

  render(
    <StrictMode>
      <TaskList listAtom={todosAtom} />
    </StrictMode>,
  )

  expect(screen.getByTestId('list')).toHaveTextContent(
    'get cat food+get dragon food+help nana+',
  )

  fireEvent.click(screen.getByTestId('help nana-insertbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'get cat food+get dragon food+new task1+help nana+',
  )

  fireEvent.click(screen.getByTestId('get cat food-insertbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'new task2+get cat food+get dragon food+new task1+help nana+',
  )

  fireEvent.click(screen.getByTestId('addtaskbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'new task2+get cat food+get dragon food+new task1+help nana+end+',
  )
})

it('moving atoms', () => {
  const todosAtom = atom<TodoItem[]>([
    { task: 'get cat food' },
    { task: 'get dragon food' },
    { task: 'help nana' },
  ])

  const TaskList = ({ listAtom }: { listAtom: typeof todosAtom }) => {
    const [atoms, dispatch] = useAtom(splitAtom(listAtom))
    return (
      <ul data-testid="list">
        {atoms.map((anAtom, index) => (
          <TaskItem
            key={`${anAtom}`}
            onMoveLeft={() => {
              if (index === 0) {
                dispatch({
                  type: 'move',
                  atom: anAtom,
                })
              } else if (index > 0) {
                dispatch({
                  type: 'move',
                  atom: anAtom,
                  before: atoms[index - 1] as PrimitiveAtom<TodoItem>,
                })
              }
            }}
            onMoveRight={() => {
              if (index === atoms.length - 1) {
                dispatch({
                  type: 'move',
                  atom: anAtom,
                })
              } else if (index < atoms.length - 1) {
                dispatch({
                  type: 'move',
                  atom: anAtom,
                  before: atoms[index + 2] as PrimitiveAtom<TodoItem>,
                })
              }
            }}
            itemAtom={anAtom}
          />
        ))}
      </ul>
    )
  }

  const TaskItem = ({
    itemAtom,
    onMoveLeft,
    onMoveRight,
  }: {
    itemAtom: PrimitiveAtom<TodoItem>
    onMoveLeft: () => void
    onMoveRight: () => void
  }) => {
    const [value] = useAtom(itemAtom)
    return (
      <li>
        <div>{value.task}</div>
        <button data-testid={`${value.task}-leftbutton`} onClick={onMoveLeft}>
          &lt;
        </button>
        <button data-testid={`${value.task}-rightbutton`} onClick={onMoveRight}>
          &gt;
        </button>
      </li>
    )
  }

  render(
    <StrictMode>
      <TaskList listAtom={todosAtom} />
    </StrictMode>,
  )

  expect(screen.getByTestId('list')).toHaveTextContent(
    'get cat food<>get dragon food<>help nana<>',
  )

  fireEvent.click(screen.getByTestId('help nana-leftbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'get cat food<>help nana<>get dragon food<>',
  )

  fireEvent.click(screen.getByTestId('get cat food-rightbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'help nana<>get cat food<>get dragon food<>',
  )

  fireEvent.click(screen.getByTestId('get cat food-rightbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'help nana<>get dragon food<>get cat food<>',
  )

  fireEvent.click(screen.getByTestId('help nana-leftbutton'))
  expect(screen.getByTestId('list')).toHaveTextContent(
    'get dragon food<>get cat food<>help nana<>',
  )
})

it('read-only array atom', () => {
  const todosAtom = atom<TodoItem[]>(() => [
    { task: 'get cat food', checked: false },
    { task: 'get dragon food', checked: false },
  ])

  const TaskList = ({ listAtom }: { listAtom: typeof todosAtom }) => {
    const [atoms] = useAtom(splitAtom(listAtom))
    return (
      <>
        {atoms.map((anAtom) => (
          <TaskItem key={`${anAtom}`} itemAtom={anAtom} />
        ))}
      </>
    )
  }

  const TaskItem = ({ itemAtom }: { itemAtom: Atom<TodoItem> }) => {
    const [value] = useAtom(itemAtom)
    return (
      <li>
        <input
          data-testid={`${value.task}-checkbox`}
          type="checkbox"
          checked={value.checked || false}
          readOnly
        />
      </li>
    )
  }

  render(
    <StrictMode>
      <TaskList listAtom={todosAtom} />
    </StrictMode>,
  )

  const catBox = screen.getByTestId('get cat food-checkbox') as HTMLInputElement
  const dragonBox = screen.getByTestId(
    'get dragon food-checkbox',
  ) as HTMLInputElement

  expect(catBox).not.toBeChecked()
  expect(dragonBox).not.toBeChecked()
})

it('no error with cached atoms (fix 510)', () => {
  const filterAtom = atom('all')
  const numsAtom = atom<number[]>([0, 1, 2, 3, 4])
  const filteredAtom = atom<number[]>((get) => {
    const filter = get(filterAtom)
    const nums = get(numsAtom)
    if (filter === 'even') {
      return nums.filter((num) => num % 2 === 0)
    }
    return nums
  })
  const filteredAtomsAtom = splitAtom(filteredAtom, (num) => num)

  function useCachedAtoms<T>(atoms: T[]) {
    const prevAtoms = useRef<T[]>(atoms)
    return prevAtoms.current
  }

  type NumItemProps = { atom: Atom<number> }

  const NumItem = ({ atom }: NumItemProps) => {
    const [readOnlyItem] = useAtom(atom)
    if (typeof readOnlyItem !== 'number') {
      throw new Error('expecting a number')
    }
    return <>{readOnlyItem}</>
  }

  function Filter() {
    const [, setFilter] = useAtom(filterAtom)
    return <button onClick={() => setFilter('even')}>button</button>
  }

  const Filtered = () => {
    const [todos] = useAtom(filteredAtomsAtom)
    const cachedAtoms = useCachedAtoms(todos)

    return (
      <>
        {cachedAtoms.map((atom) => (
          <NumItem key={`${atom}`} atom={atom} />
        ))}
      </>
    )
  }

  render(
    <StrictMode>
      <Filter />
      <Filtered />
    </StrictMode>,
  )

  expect(screen.getByText('01234')).toBeInTheDocument()
  fireEvent.click(screen.getByText('button'))
  expect(screen.getByText('01234')).toBeInTheDocument()
})

it('variable sized split atom', () => {
  const lengthAtom = atom(3)
  const collectionAtom = atom<number[]>([])
  const collectionAtomsAtom = splitAtom(collectionAtom)
  const derivativeAtom = atom((get) =>
    get(collectionAtomsAtom).map((ca) => get(ca)),
  )

  function App() {
    const [length, setLength] = useAtom(lengthAtom)
    const setCollection = useSetAtom(collectionAtom)
    const [derivative] = useAtom(derivativeAtom)
    useEffect(() => {
      setCollection([1, 2, 3].splice(0, length))
    }, [length, setCollection])
    return (
      <div>
        <button onClick={() => setLength(2)}>button</button>
        numbers: {derivative.join(',')}
      </div>
    )
  }

  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

  expect(screen.getByText('numbers: 1,2,3')).toBeInTheDocument()

  fireEvent.click(screen.getByText('button'))
  expect(screen.getByText('numbers: 1,2')).toBeInTheDocument()
})

it('should not update split atom when single item is set to identical value', () => {
  const initialCollection = [1, 2, 3]
  const collectionAtom = atom<number[]>(initialCollection)
  const collectionAtomsAtom = splitAtom(collectionAtom)

  function App() {
    const collectionAtoms = useAtomValue(collectionAtomsAtom)
    const setItem2 = useSetAtom(collectionAtoms[1]!)
    const currentCollection = useAtomValue(collectionAtom)
    return (
      <div>
        <button onClick={() => setItem2(2)}>button</button>
        changed: {(!Object.is(currentCollection, initialCollection)).toString()}
      </div>
    )
  }

  render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

  expect(screen.getByText('changed: false')).toBeInTheDocument()

  fireEvent.click(screen.getByText('button'))
  expect(screen.getByText('changed: false')).toBeInTheDocument()
})

it('should throw error when writing to a removed item atom', () => {
  const store = createStore()
  const arrAtom = atom([1, 2, 3])
  const splittedAtom = splitAtom(arrAtom)

  const atomList = store.get(splittedAtom)
  const secondAtom = atomList[1]!

  store.set(arrAtom, [])

  expect(() => store.set(secondAtom, 10)).toThrow(
    'splitAtom: index out of bounds for write',
  )
})
