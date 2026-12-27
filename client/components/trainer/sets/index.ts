/**
 * Algorithm set screens, as the trainer shell (Trainer.tsx) imports them (trainer-sets 10).
 *
 * - Each draws its own header (TrainerToolbar) and scrolls its own content: the trainer locks the
 *   page body.
 * - The set code of AlgSetPage / SetPicker comes from the URL (`parseSetPath(location.pathname)`).
 * - CommunitySets and AlgSetPage also render for a signed-out visitor (2.4); their own Start and
 *   Save buttons send to `/login?redirect=<address>`. MySets shows a visitor its Community Sets
 *   entry over the sign-in screen. SetPicker only renders signed in.
 */
export {default as MySets} from './MySets';
export {default as CommunitySets} from './CommunitySets';
export {default as AlgSetPage} from './AlgSetPage';
export {default as SetPicker} from './picker/SetPicker';
