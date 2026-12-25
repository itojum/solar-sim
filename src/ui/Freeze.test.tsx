import { expect, it } from 'vitest'
import { renderToString } from 'react-dom/server'
import { Freeze } from './Freeze'

it('renders its children whether or not it starts covered', () => {
  for (const when of [false, true])
    expect(
      renderToString(
        <Freeze when={when}>
          <p>地図</p>
        </Freeze>,
      ),
    ).toBe('<p>地図</p>')
})
