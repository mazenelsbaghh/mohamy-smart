import 'dart:async';
import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:mohamy_smart_mobile/app/app_state.dart';
import 'package:mohamy_smart_mobile/core/services/api_service.dart';
import 'fake_api_service.dart';
import 'fake_signalr_service.dart';

class SwitchingAccounts extends FakeApiService {
  bool changed = false;
  final pending = Completer<Map<String, dynamic>>();
  final started = Completer<void>();
  bool delay = false;

  @override
  Future<Map<String, dynamic>> getProfile() async => {
    'succeeded': true,
    'data': {'profileId': changed ? 'b' : 'a', 'fullName': changed ? 'B' : 'A'},
  };

  @override
  Future<Map<String, dynamic>> fetchCases({
    int pageNumber = 1,
    int pageSize = 50,
  }) async {
    if (changed) return {'succeeded': false};
    if (delay) {
      started.complete();
      return pending.future;
    }
    return super.fetchCases();
  }
}

class WorkflowServer extends FakeApiService {
  final submissions = <String?>[];
  int started = 0;

  @override
  Future<String> startWorkflowRun(String caseId, String workflowType) async =>
      'run-${++started}';

  @override
  Future<Map<String, dynamic>> triggerAiJob({
    required String caseId,
    required String stepType,
    required String workflowType,
    required int stepNumber,
    String? runId,
    String inputJson = '{}',
  }) async {
    submissions.add(runId);
    return {'succeeded': true};
  }
}

class WorkflowEvents extends FakeSignalRService {
  final jobs = StreamController<Map<String, dynamic>>.broadcast(sync: true);
  @override
  Stream<Map<String, dynamic>> get onJobCompleted => jobs.stream;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  test(
    'failed refresh and delayed responses cannot expose cases from the previous account',
    () async {
      final api = SwitchingAccounts();
      final state = AppState(
        apiService: api,
        signalRService: FakeSignalRService(),
      );
      await state.login('a', 'test');
      expect(state.cases, isNotEmpty);
      api.delay = true;
      final stale = state.fetchLiveData();
      await api.started.future;
      state.logout();
      expect(state.cases, isEmpty);
      expect(state.clients, isEmpty);
      expect(state.profile.id, isEmpty);
      api.changed = true;
      await state.login('b', 'test');
      api.pending.complete(await FakeApiService().fetchCases());
      await stale;
      expect(state.profile.id, 'b');
      expect(state.cases, isEmpty);
      expect(state.apiGaps, contains('القضايا'));
    },
  );

  test(
    'cookie-only login, cold restart, and refresh rotation keep the new session usable',
    () async {
      final server = MockClient((request) async {
        final path = request.url.pathSegments.last;
        if (path == 'me') {
          expect(request.headers['Authorization'], 'Bearer session2');
          return http.Response('{"succeeded":true}', 200);
        }
        if (path == 'refresh-token') {
          expect(jsonDecode(request.body)['refreshToken'], 'refresh+/=');
        }
        final session = path == 'login' ? 'session1' : 'session2';
        return http.Response(
          '{"succeeded":true,"data":{"accessToken":"","refreshToken":""}}',
          200,
          headers: {
            'set-cookie':
                '__Host-session=$session; path=/; HttpOnly, __Host-refresh=refresh%2B%2F%3D; path=/; HttpOnly',
          },
        );
      });
      final first = ApiService(transport: server);
      expect((await first.login('a', 'b'))['succeeded'], true);
      final second = ApiService(transport: server);
      expect(await second.restoreSession(), true);
      expect((await second.getProfile())['succeeded'], true);
    },
  );

  test(
    'parallel requests renew once and logout revokes the rotated credential',
    () async {
      var renewals = 0;
      var revocations = 0;
      final server = MockClient((request) async {
        switch (request.url.pathSegments.last) {
          case 'login':
            return http.Response(
              '{"succeeded":true,"data":{"accessToken":"a","refreshToken":"r"}}',
              200,
            );
          case 'me':
            if (request.headers['Authorization'] == 'Bearer a') {
              return http.Response('{}', 401);
            }
            expect(request.headers['Authorization'], 'Bearer b');
            return http.Response('{"succeeded":true}', 200);
          case 'refresh-token':
            renewals++;
            expect(jsonDecode(request.body)['refreshToken'], 'r');
            return http.Response(
              '{"succeeded":true,"data":{"accessToken":"b","refreshToken":"s"}}',
              200,
            );
          case 'csrf-token':
            expect(request.headers['Authorization'], 'Bearer b');
            return http.Response(
              '{"data":{"token":"header"}}',
              200,
              headers: {'set-cookie': 'XSRF-TOKEN=cookie; path=/'},
            );
          case 'revoke-refresh-token':
            revocations++;
            expect(request.headers['Cookie'], 'XSRF-TOKEN=cookie');
            expect(request.headers['X-XSRF-TOKEN'], 'header');
            expect(jsonDecode(request.body)['refreshToken'], 's');
            return http.Response('{"succeeded":true}', 200);
          default:
            fail('unexpected request');
        }
      });
      final api = ApiService(transport: server);
      await api.login('a', 'test');
      final responses = await Future.wait([api.getProfile(), api.getProfile()]);
      expect(responses.every((item) => item['succeeded'] == true), isTrue);
      expect(renewals, 1);
      await api.logout();
      expect(revocations, 1);
      expect(api.accessToken, isNull);
      expect(await ApiService(transport: server).restoreSession(), isFalse);
    },
  );

  test(
    'all steps share one paid run and old completions stay out of a new draft',
    () async {
      final server = WorkflowServer();
      final events = WorkflowEvents();
      addTearDown(events.jobs.close);
      final state = AppState(apiService: server, signalRService: events);
      await state.login('a', 'test');
      expect(
        state.workflowsForCase('case').map((item) => item.pointCost),
        everyElement(1),
      );
      Future<bool> submit(int step) => state.submitWorkflowStep(
        caseId: 'case',
        workflowType: 'admin-complaint',
        step: step,
        inputJson: '{}',
        stepType: step == 1
            ? 'AdminComplaintClassification'
            : 'AdminComplaintFacts',
      );
      void complete(String id) => events.jobs.add({
        'caseId': 'case',
        'runId': id,
        'workflowType': 'admin-complaint',
        'stepType': 'AdminComplaintClassification',
        'resultJson': '{"category":"civil"}',
      });
      expect(await submit(1), isTrue);
      complete('run-1');
      expect(
        state
            .getOrCreateDraft('case', 'admin-complaint')
            .outputs[1]?['category'],
        'civil',
      );
      expect(await submit(2), isTrue);
      state.startNewWorkflowRun('case', 'admin-complaint');
      expect(await submit(1), isTrue);
      complete('run-1');
      expect(
        state.getOrCreateDraft('case', 'admin-complaint').outputs,
        isEmpty,
      );
      expect(server.submissions, ['run-1', 'run-1', 'run-2']);
    },
  );

  test('case creation sends the selected server category', () async {
    final api = ApiService(
      transport: MockClient((request) async {
        expect(jsonDecode(request.body)['caseTypeIds'], [17]);
        return http.Response('{"succeeded":true}', 200);
      }),
    );
    await api.createCase(
      title: 'Title',
      number: '2',
      court: 'court',
      clientName: 'name',
      caseTypeId: 17,
    );
  });
}
