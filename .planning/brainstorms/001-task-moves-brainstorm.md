# Move tasks between lists and projects

A member selects one or more tasks and one active destination list. The list identifies the project. Individual editing, drag and drop, bulk selection and MCP share one move operation. The destination picker includes visible projects outside the current filter.

| Case                                                                              | Result                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same project                                                                      | Move the selected tasks. Keep parent links unless explicitly changed.                                                                                                              |
| Another project                                                                   | Move each selected task and its descendants together. Detach roots from parents left behind. Carry comments, attachments and linked time. Keep assignments to destination members. |
| Mixed selection or overlapping subtrees                                           | Process each task once.                                                                                                                                                            |
| No destination, archived destination, invalid parent or insufficient write access | Show the error and roll back the whole selection.                                                                                                                                  |
| Retry or concurrent changes                                                       | The move is transactional. Repeating the same destination preserves links.                                                                                                         |

Verify the actual move, linked data, overlapping selections and rollback against PostgreSQL before deployment.

Verified against PostgreSQL and the built application in Edge. Single and bulk transfers from a filtered list reached the selected destination. See the task-move entry in the runtime verification register.
