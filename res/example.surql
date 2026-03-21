-- Define schema
DEFINE TABLE user SCHEMAFULL PERMISSIONS FOR select, create FULL FOR update WHERE $auth.id = id FOR delete WHERE $auth.role = 'admin';

DEFINE FIELD name ON TABLE user TYPE string ASSERT string::len($value) >= 2;

DEFINE FIELD email ON TABLE user TYPE string ASSERT string::is::email($value);

DEFINE FIELD created_at ON TABLE user TYPE datetime VALUE time::now() DEFAULT time::now();

DEFINE INDEX idx_user_email ON TABLE user FIELDS email UNIQUE;

DEFINE EVENT user_created ON TABLE user WHEN $event = 'CREATE' THEN {
    CREATE notification SET type = 'welcome', target = $after.id, message = 'Welcome, ' + $after.name + '!', created_at = time::now();
};



-- Define access
DEFINE ACCESS user_access ON DATABASE TYPE RECORD SIGNUP (
	CREATE user SET name = $name, email = $email, password = crypto::argon2::generate($password)
) SIGNIN (
	SELECT * FROM user WHERE email = $email AND crypto::argon2::compare(password, $password)
) DURATION FOR TOKEN 1h, FOR SESSION 24h;

-- Custom function
DEFINE FUNCTION fn::user::get_feed($user_id: record<user>, $limit: int) {
	LET $following = SELECT VALUE ->follows->user FROM $user_id;
	RETURN SELECT *, (SELECT VALUE count() FROM ->likes) AS like_count, IF $user_id IN ->likes<-user THEN true ELSE false END AS liked FROM post WHERE author IN $following AND deleted_at IS NONE ORDER BY created_at DESC LIMIT $limit;
};

-- Transaction example
BEGIN TRANSACTION;
LET $sender = (UPDATE account:alice SET balance -= 100 WHERE balance >= 100 RETURN AFTER);

IF array::len($sender) = 0 {
	THROW { code: 400, message: 'Insufficient funds' };
};
 
UPDATE account:bob SET balance += 100;

RELATE account:alice->transfer->account:bob SET amount = 100, currency = 'EUR', timestamp = time::now();
COMMIT TRANSACTION;