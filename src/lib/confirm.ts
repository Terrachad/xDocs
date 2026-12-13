// A question before a step that cannot easily be taken back, on the app's one dialog (src/ui/panels.css): what is about to happen,
// what follows from it, and two answers. Escape, a click outside or Cancel keep things as they are; the safe
// answer has focus. Plain DOM, so the board engine and the React screens share it.

export type ConfirmOptions = {
  title: string;
  body?: string;
  /** The words on the button that goes ahead, such as "Delete". */
  confirm: string;
  cancel?: string;
};

let opened = 0;

export function confirmAction({ title, body, confirm, cancel = 'Cancel' }: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    opened += 1;
    const dialog = document.createElement('dialog');
    dialog.className = 'dialog confirm';
    const box = document.createElement('div');
    box.className = 'confirm-box';
    const heading = document.createElement('h2');
    heading.className = 'dialog-title';
    heading.id = `confirm-title-${opened}`;
    heading.textContent = title;
    dialog.setAttribute('aria-labelledby', heading.id);
    box.append(heading);
    if (body) {
      const text = document.createElement('p');
      text.className = 'dialog-text';
      text.id = `confirm-body-${opened}`;
      text.textContent = body;
      dialog.setAttribute('aria-describedby', text.id);
      box.append(text);
    }
    const actions = document.createElement('div');
    actions.className = 'row-wrap dialog-actions';
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.className = 'btn btn-secondary';
    keep.textContent = cancel;
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'btn btn-primary';
    go.textContent = confirm;
    actions.append(keep, go);
    box.append(actions);
    dialog.append(box);

    let answered = false;
    const finish = (yes: boolean) => {
      if (answered) return;
      answered = true;
      dialog.close();
      dialog.remove();
      resolve(yes);
    };
    keep.addEventListener('click', () => finish(false));
    go.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(false);
    });
    // The dialog itself is only hit outside the box: a click on the dimmed page around it.
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) finish(false);
    });

    document.body.append(dialog);
    dialog.showModal();
    keep.focus();
  });
}
