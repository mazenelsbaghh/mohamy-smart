import 'dart:async';
import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

/// The native client uses the server's existing cookie-only login response.
/// Only the rotating refresh credential survives a process restart.
class SessionClient extends http.BaseClient {
  SessionClient(this.origin, this._transport);

  final String origin;
  final http.Client _transport;
  static const _storage = FlutterSecureStorage();
  String get _key => 'mohamy.refresh.${Uri.encodeComponent(origin)}';
  String? accessToken;
  String? _refresh;
  int _generation = 0;
  Future<bool>? _renewal;
  void Function()? onExpired;

  Uri _auth(String path) => Uri.parse('$origin/api/v1/Auth/$path');

  String? _cookie(http.Response response, String name) {
    final cookies = response.headers['set-cookie'] ?? '';
    final match = RegExp(
      '(?:^|,\\s*)(?:__Host-)?$name=([^;,]+)',
    ).firstMatch(cookies);
    return match == null ? null : Uri.decodeComponent(match[1]!);
  }

  Future<Map<String, dynamic>> login(String phone, String password) async {
    final generation = ++_generation;
    final response = await _transport
        .post(
          _auth('login'),
          headers: {'Accept': 'application/json'},
          body: {'PhoneNumber': phone.trim(), 'Password': password},
        )
        .timeout(const Duration(seconds: 25));
    return _accept(response, generation);
  }

  Future<Map<String, dynamic>> _accept(
    http.Response response,
    int generation,
  ) async {
    final envelope =
        jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
    if (envelope['succeeded'] != true || response.statusCode != 200) {
      return {...envelope, 'succeeded': false};
    }
    final credentials = envelope['data'] as Map<String, dynamic>;
    final access =
        _cookie(response, 'session') ?? credentials['accessToken'] as String?;
    final refresh =
        _cookie(response, 'refresh') ?? credentials['refreshToken'] as String?;
    if (generation != _generation ||
        access == null ||
        access.isEmpty ||
        refresh == null ||
        refresh.isEmpty) {
      return {'succeeded': false, 'message': 'تعذر إنشاء جلسة آمنة.'};
    }
    await _storage.write(key: _key, value: refresh);
    if (generation != _generation) return {'succeeded': false};
    accessToken = access;
    _refresh = refresh;
    return {
      'succeeded': true,
      'data': {'accessToken': access},
    };
  }

  Future<bool> restore() async {
    final generation = _generation;
    final stored = await _storage.read(key: _key);
    if (stored == null || generation != _generation) return false;
    _refresh = stored;
    return _renew();
  }

  Future<bool> _renew() =>
      _renewal ??= _rotate(_generation).whenComplete(() => _renewal = null);

  Future<bool> _rotate(int generation) async {
    final response = await _transport
        .post(
          _auth('refresh-token'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({'refreshToken': _refresh}),
        )
        .timeout(const Duration(seconds: 20));
    if (generation != _generation) return false;
    if (const {400, 401, 403}.contains(response.statusCode)) {
      accessToken = _refresh = null;
      await _storage.delete(key: _key);
      if (generation == _generation) onExpired?.call();
      return false;
    }
    if (response.statusCode != 200) return false;
    return (await _accept(response, generation))['succeeded'] == true;
  }

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    if (request.url.origin != origin) throw StateError('Unexpected API origin');
    final generation = _generation;
    final access = accessToken;
    request.followRedirects = false;
    if (access != null) request.headers['Authorization'] = 'Bearer $access';
    final response = await _transport
        .send(request)
        .timeout(const Duration(seconds: 90));
    if (response.statusCode != 401 ||
        _refresh == null ||
        generation != _generation) {
      return response;
    }
    if (access == accessToken && !await _renew()) return response;
    if (generation != _generation || request is! http.Request) return response;
    await response.stream.drain<void>();
    final retry = http.Request(request.method, request.url)
      ..followRedirects = false
      ..headers.addAll(request.headers)
      ..headers['Authorization'] = 'Bearer $accessToken'
      ..bodyBytes = request.bodyBytes;
    return _transport.send(retry).timeout(const Duration(seconds: 90));
  }

  Future<void> logout() async {
    _generation++;
    final access = accessToken;
    final refresh = _refresh;
    accessToken = _refresh = null;
    _renewal = null;
    await _storage.delete(key: _key);
    if (access == null || refresh == null) return;
    final auth = {'Authorization': 'Bearer $access'};
    final csrf = await _transport
        .get(_auth('csrf-token'), headers: auth)
        .timeout(const Duration(seconds: 8));
    final cookie = _cookie(csrf, 'XSRF-TOKEN');
    if (csrf.statusCode != 200 || cookie == null) {
      throw http.ClientException('Unable to confirm session revocation');
    }
    final token = jsonDecode(csrf.body)['data']['token'] as String;
    final response = await _transport
        .post(
          _auth('revoke-refresh-token'),
          headers: {
            ...auth,
            'Cookie': 'XSRF-TOKEN=$cookie',
            'X-XSRF-TOKEN': token,
            'Content-Type': 'application/json',
          },
          body: jsonEncode({'refreshToken': refresh}),
        )
        .timeout(const Duration(seconds: 8));
    if (response.statusCode != 200 ||
        jsonDecode(response.body)['succeeded'] != true) {
      throw http.ClientException('Session revocation failed');
    }
  }

  @override
  void close() => _transport.close();
}
