---
# approved: CU8: The CU18 timing test passes reliably on a loaded machine and still fails when a quadratic slowdown is reintroduced.
# TASK-279 wargaming (Wrecker). Derived from the approved case text, not from the code.
id: CU8
name: The CU18 timing test is reliable under load and still catches a quadratic slowdown
actor: Developer
level: user_goal
scope: tests/framework-bug-report.spec.js CU18 timing test
spec_version: CU8-v1
trigger: "The CU18 timing test is run"
no_action_after_end: true

fog:
  success_postcondition: 4
  failure_postcondition: 4

initial_world:
  machine_loaded: false
  quadratic_slowdown: false
  test_ran: false
  test_passed: false

success_postcondition:
  all:
    - { op: eq, path: test_ran, value: true }
    - { op: eq, path: test_passed, value: true }
    - { op: eq, path: quadratic_slowdown, value: false }
failure_postcondition:
  all:
    - { op: eq, path: test_ran, value: true }
    - { op: eq, path: test_passed, value: false }
    - { op: eq, path: quadratic_slowdown, value: true }

referenced_states:
  - machine_loaded
  - quadratic_slowdown
  - test_ran
---

## Main flow

1. [load_the_machine] Developer: runs other heavy work so the machine is loaded.
   - effect: { machine_loaded: true }
   - goto: 2
2. [run_timing_test] Developer: runs the CU18 timing test on the loaded machine → it passes.
   - requires: { all: [ { op: eq, path: machine_loaded, value: true }, { op: eq, path: quadratic_slowdown, value: false } ] }
   - effect: { test_ran: true, test_passed: true }
   - goto: 3
3. [read_test_result] Developer: reads the test result.
   - requires: { op: eq, path: test_ran, value: true }
   - goto: end_success

## Exception flows

- 1a. condition: a quadratic slowdown is reintroduced in the scrubber
  - anchor: 1
  - recovery: the developer removes the slowdown and runs the test again
  - 1a1. [reintroduce_quadratic_slowdown] Developer: reintroduces a quadratic slowdown in the scrubber.
    - effect: { quadratic_slowdown: true }
    - goto: 1a2
  - 1a2. [run_timing_test_with_slowdown] Developer: runs the CU18 timing test → it fails.
    - effect: { test_ran: true, test_passed: false }
    - goto: end_failure
