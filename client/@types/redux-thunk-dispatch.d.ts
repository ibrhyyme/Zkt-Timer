import {Action, UnknownAction} from 'redux';

// The store runs redux-thunk, so dispatch also takes a thunk and returns what it
// returns. redux-thunk 3 lists this as 'redux-thunk/extend-redux', but the published
// package does not contain that file. react-redux types useDispatch() with redux's
// own Dispatch, which knows only plain actions.
declare module 'redux' {
	export interface Dispatch<A extends Action = UnknownAction> {
		<R>(thunk: (dispatch: Dispatch<A>, getState: () => any) => R): R;
	}
}
